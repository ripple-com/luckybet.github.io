
      import { initializeApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
      import {
        getAuth, onAuthStateChanged, setPersistence, browserLocalPersistence,
        createUserWithEmailAndPassword, signInWithEmailAndPassword,
        signInAnonymously, signInWithPhoneNumber, RecaptchaVerifier,
        GoogleAuthProvider, FacebookAuthProvider, signInWithPopup,
        updateProfile, signOut, EmailAuthProvider, reauthenticateWithCredential,
        updatePassword, multiFactor, PhoneAuthProvider, PhoneMultiFactorGenerator,
        linkWithCredential, sendPasswordResetEmail,
        browserSessionPersistence
      } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
      import {
        getFirestore, doc, getDoc, getDocs, setDoc, updateDoc, onSnapshot, serverTimestamp, runTransaction, collection, query, where, limit
      } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js";

      const firebaseConfig = {
        apiKey: "AIzaSyCBRgFWPwZuxR4IT1rWciEyz4aZ-8CeE6E",
        authDomain: "luckybet-ce14b.firebaseapp.com",
        projectId: "luckybet-ce14b",
        storageBucket: "luckybet-ce14b.firebasestorage.app",
        messagingSenderId: "196934113642",
        appId: "1:196934113642:web:0013306a4a6e3a0e622d13",
        measurementId: "G-9F4ETC064M"
      };

      const firebaseApp = initializeApp(firebaseConfig);
      const auth = getAuth(firebaseApp);
      const db = getFirestore(firebaseApp);
      window.smbetFirebaseAuth = auth;
      window.smbetFirebaseDb = db;

      // Private user data is stored under the Firebase Auth UID, never a public profile ID.
      const privateProfileRef = uid => doc(db, 'users', uid, 'private', 'profile');
      const userWithdrawalsRef = uid => collection(db, 'users', uid, 'withdrawals');

      window.loadProfileFromFirebase = async function () {
        const user = auth.currentUser;
        if (!user) throw new Error('Please sign in before loading your profile.');
        const snap = await getDoc(privateProfileRef(user.uid));
        return snap.exists() ? snap.data() : null;
      };

      // Profile is write-once: transaction prevents a second save from replacing it.
      window.createProfileInFirebase = async function (profile) {
        const user = auth.currentUser;
        if (!user) throw new Error('Please sign in before saving your profile.');
        const ref = privateProfileRef(user.uid);
        return await runTransaction(db, async tx => {
          const snap = await tx.get(ref);
          if (snap.exists()) return { created: false, data: snap.data() };
          const payload = {
            ...profile,
            uid: user.uid,
            profileId: String(window.currentUser?.id || ''),
            locked: true,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp()
          };
          tx.set(ref, payload);
          return { created: true, data: profile };
        });
      };

      window.saveWithdrawalToFirebase = async function (requestData) {
        const user = auth.currentUser;
        if (!user) throw new Error('Please sign in before saving a withdrawal request.');
        if (!requestData?.id) throw new Error('Withdrawal request ID is missing.');
        const requestRef = doc(userWithdrawalsRef(user.uid), String(requestData.id));
        const playerRef = doc(db, 'players', String(window.currentUser?.id || ''));
        return await runTransaction(db, async tx => {
          const requestSnap = await tx.get(requestRef);
          const oldRequest = requestSnap.exists() ? requestSnap.data() : null;
          const isNewPending = !oldRequest && requestData.status === 'PENDING';
          const isProfileCompletion = oldRequest?.status === 'NEEDS_PROFILE' && requestData.status === 'PENDING';

          if (oldRequest && !isProfileCompletion) return { saved: false, unchanged: true };

          if (isNewPending || isProfileCompletion) {
            const playerSnap = await tx.get(playerRef);
            if (!playerSnap.exists()) throw new Error('Player wallet was not found.');
            const balance = Number(playerSnap.data()?.balance);
            const amount = Number(requestData.amount);
            if (!Number.isFinite(balance) || !Number.isFinite(amount) || amount <= 0 || balance < amount) {
              throw new Error('Insufficient Firestore wallet balance for this withdrawal.');
            }
            tx.update(playerRef, { balance: Number((balance - amount).toFixed(2)), updatedAt: serverTimestamp() });
          }

          tx.set(requestRef, {
            ...requestData,
            uid: user.uid,
            profileId: String(window.currentUser?.id || ''),
            createdAt: oldRequest?.createdAt || serverTimestamp(),
            updatedAt: serverTimestamp()
          }, { merge: true });
          return { saved: true, debited: isNewPending || isProfileCompletion };
        });
      };

      window.loadWithdrawalsFromFirebase = async function () {
        const user = auth.currentUser;
        if (!user) throw new Error('Please sign in before loading withdrawal requests.');
        const snap = await getDocs(userWithdrawalsRef(user.uid));
        return snap.docs.map(item => item.data()).sort((a, b) => String(b.id || '').localeCompare(String(a.id || '')));
      };

      // Shared wallet bridge: indexd.html credits players/{10-digit Profile ID}.
      // Create that same player record at registration/login and listen for agent deposits.
      let playerWalletUnsubscribe = null;
      let balanceWriteQueue = Promise.resolve();
      window.persistPlayerBalanceToFirebase = function (targetBalance) {
        const profileId = String(window.currentUser?.id || '');
        if (!auth.currentUser || !/^\\d{10}$/.test(profileId)) return Promise.resolve();
        const desired = Number(targetBalance);
        if (!Number.isFinite(desired) || desired < 0) return Promise.reject(new Error('Invalid wallet balance.'));
        balanceWriteQueue = balanceWriteQueue.then(async () => {
          const playerRef = doc(db, 'players', profileId);
          await runTransaction(db, async tx => {
            const snap = await tx.get(playerRef);
            if (!snap.exists()) throw new Error('Player wallet document does not exist.');
            tx.update(playerRef, { balance: Number(desired.toFixed(2)), updatedAt: serverTimestamp() });
          });
        });
        return balanceWriteQueue;
      };
      window.connectPlayerWallet = async function (account) {
        if (!account?.id) return;
        if (playerWalletUnsubscribe) {
          playerWalletUnsubscribe();
          playerWalletUnsubscribe = null;
        }
        const playerRef = doc(db, 'players', String(account.id));
        try {
          const existing = await getDoc(playerRef);
          if (!existing.exists()) {
            await setDoc(playerRef, {
              profileId: String(account.id),
              uid: account.uid || '',
              registered: true,
              balance: Number(account.balance) || 0,
              createdAt: serverTimestamp()
            });
          } else {
            const playerData = existing.data() || {};
            const storedBalance = Number(playerData.balance);
            if (!Number.isFinite(storedBalance)) {
              await updateDoc(playerRef, {
                balance: Number(account.balance) || 0,
                registered: true,
                uid: account.uid || '',
                updatedAt: serverTimestamp()
              });
            } else if (playerData.registered !== true) {
              await updateDoc(playerRef, { registered: true, uid: account.uid || '' });
            }
          }
          playerWalletUnsubscribe = onSnapshot(playerRef, snap => {
            if (!snap.exists()) return;
            const remoteBalance = Number(snap.data()?.balance);
            if (!Number.isFinite(remoteBalance)) return;
            window.applyRemotePlayerBalance?.(remoteBalance, String(account.id));
          }, error => console.error('Player wallet sync error:', error));
        } catch (error) {
          console.error('Could not connect player wallet:', error);
          const box = document.getElementById('reg-auth-message');
          if (box) {
            box.textContent = 'Wallet connection failed. Please refresh and sign in again.';
            box.classList.remove('hidden');
          }
        }
      };
      await setPersistence(auth, browserLocalPersistence);
      window.currentLoginTab = 'oneclick';

      let phoneConfirmation = null;
      let recaptchaVerifier = null;
      let authFlowInProgress = false;

      function showAuthMessage(message, isError = true) {
        const box = document.getElementById('reg-auth-message');
        if (!box) return;
        box.textContent = message;
        box.className = 'rounded-lg px-3 py-2.5 text-xs font-bold ' +
          (isError ? 'bg-rose-50 text-rose-700 border border-rose-200' : 'bg-emerald-50 text-emerald-700 border border-emerald-200');
        box.classList.remove('hidden');
      }

      function friendlyAuthError(error) {
        const code = error?.code || '';
        const messages = {
          'auth/email-already-in-use': 'This email is already registered. Please log in.',
          'auth/invalid-email': 'Please enter a valid email address.',
          'auth/weak-password': 'Choose a stronger password with at least 6 characters.',
          'auth/invalid-credential': 'The email or password is incorrect.',
          'auth/user-disabled': 'This account has been disabled.',
          'auth/too-many-requests': 'Too many attempts. Please wait and try again.',
          'auth/operation-not-allowed': 'This sign-in method is not enabled in Firebase yet.',
          'auth/unauthorized-domain': 'This website domain is not authorized in Firebase Authentication settings.',
          'auth/popup-blocked': 'The sign-in popup was blocked. Allow popups and try again.',
          'auth/account-exists-with-different-credential': 'This email already uses another sign-in method.',
          'auth/invalid-phone-number': 'Enter a valid phone number with country code, e.g. +94771234567.',
          'auth/captcha-check-failed': 'Phone verification failed. Refresh the page and try again.',
          'auth/quota-exceeded': 'SMS quota exceeded. Please try again later.'
        };
        return messages[code] || error?.message || 'Something went wrong. Please try again.';
      }

      // Unique 10-digit Profile ID allocation. A Firestore transaction reserves
      // the ID and stores a UID->Profile ID mapping, so IDs remain stable on all devices.
      async function getPublicProfileId(uid) {
        const mappingRef = doc(db, 'userProfiles', uid);
        const mapped = await getDoc(mappingRef);
        if (mapped.exists()) {
          const id = String(mapped.data()?.profileId || '');
          if (/^\d{10}$/.test(id)) return id;
          throw new Error('Invalid Profile ID mapping. Contact support.');
        }
        // Migrate accounts created by the previous UID-hash implementation.
        const oldPlayerQuery = query(collection(db, 'players'), where('uid', '==', uid), limit(1));
        const oldPlayerMatch = await getDocs(oldPlayerQuery);
        if (!oldPlayerMatch.empty) {
          const oldId = oldPlayerMatch.docs[0].id;
          if (/^\d{10}$/.test(oldId)) {
            await setDoc(mappingRef, { profileId: oldId, uid, migratedAt: serverTimestamp() });
            return oldId;
          }
        }
        for (let attempt = 0; attempt < 15; attempt++) {
          const random = new Uint32Array(2);
          crypto.getRandomValues(random);
          const candidate = (1000000000n + ((BigInt(random[0]) * 4294967296n + BigInt(random[1])) % 9000000000n)).toString();
          const playerRef = doc(db, 'players', candidate);
          const allocated = await runTransaction(db, async tx => {
            const mapSnap = await tx.get(mappingRef);
            if (mapSnap.exists()) return String(mapSnap.data()?.profileId || '');
            const playerSnap = await tx.get(playerRef);
            if (playerSnap.exists()) return null;
            tx.set(playerRef, { profileId: candidate, uid, registered: true, balance: 0, createdAt: serverTimestamp() });
            tx.set(mappingRef, { profileId: candidate, uid, createdAt: serverTimestamp() });
            return candidate;
          });
          if (allocated && /^\d{10}$/.test(allocated)) return allocated;
        }
        throw new Error('Could not allocate a unique Profile ID. Please try again.');
      }

      async function getAccountBalance(profileId) {
        const playerRef = doc(db, 'players', String(profileId));
        const playerSnap = await getDoc(playerRef);
        if (playerSnap.exists()) {
          const remote = Number(playerSnap.data()?.balance);
          if (Number.isFinite(remote)) return remote;
        }
        try {
          const cached = JSON.parse(localStorage.getItem('smbet_gw_user') || 'null');
          if (cached && String(cached.id || cached.profileId) === String(profileId)) {
            const local = Number(cached.balance);
            if (Number.isFinite(local)) return local;
          }
        } catch (_) {}
        return 0;
      }

      async function finishSignIn(user) {
        const profileId = await getPublicProfileId(user.uid);
        const walletBalance = await getAccountBalance(profileId);
        const account = {
          uid: user.uid,
          id: profileId,
          profileId: profileId,
          email: user.email || '',
          phone: user.phoneNumber || '',
          displayName: user.displayName || '',
          country: document.getElementById('reg-country')?.value || 'Sri Lanka',
          regDate: user.metadata?.creationTime ? new Date(user.metadata.creationTime).toLocaleDateString('en-GB') : new Date().toLocaleDateString('en-GB'),
          currency: document.getElementById('reg-currency')?.value || 'LKR',
          balance: walletBalance,
          authProvider: user.isAnonymous ? 'oneclick' : (user.providerData?.[0]?.providerId || 'firebase')
        };
        localStorage.setItem('smbet_gw_user', JSON.stringify(account));
        window.setCurrentUserFromFirebase?.(account);
        window.connectPlayerWallet?.(account);
        const idEl = document.getElementById('modal-username');
        const methodEl = document.getElementById('modal-auth-method');
        if (idEl) idEl.textContent = profileId;
        if (methodEl) methodEl.textContent = user.isAnonymous ? 'Guest account — link a verified email or phone to recover it' : (user.email || user.phoneNumber || 'Social sign-in');
        const success = document.getElementById('success-modal');
        if (success) success.classList.remove('hidden');
        authFlowInProgress = false;
        showAuthMessage('Account created successfully.', false);
      }

      window.startRegistration = async function () {
        if (authFlowInProgress) return;
        authFlowInProgress = true;
        try {
          const tab = window.currentRegTab || 'oneclick';
          if (tab === 'oneclick') {
            const result = await signInAnonymously(auth);
            await finishSignIn(result.user);
          } else if (tab === 'email') {
            const email = document.getElementById('reg-email')?.value.trim() || '';
            const password = document.getElementById('reg-email-password')?.value || '';
            if (!email || password.length < 6) throw new Error('Enter a valid email and a password with at least 6 characters.');
            const result = await createUserWithEmailAndPassword(auth, email, password);
            await updateProfile(result.user, { displayName: email.split('@')[0] });
            await finishSignIn(result.user);
          } else if (tab === 'phone') {
            authFlowInProgress = false;
            await window.sendPhoneCode();
          } else if (tab === 'socials') {
            authFlowInProgress = false;
            showAuthMessage('Choose Google or Facebook above to continue.', false);
          }
        } catch (error) {
          authFlowInProgress = false;
          showAuthMessage(friendlyAuthError(error));
        }
      };

      window.sendPhoneCode = async function () {
        try {
          const phone = document.getElementById('reg-phone')?.value.trim() || '';
          if (!/^\+[1-9]\d{7,14}$/.test(phone)) throw new Error('Enter the phone number with country code, e.g. +94771234567.');
          if (!recaptchaVerifier) {
            recaptchaVerifier = new RecaptchaVerifier(auth, 'recaptcha-container', { size: 'normal' });
          }
          phoneConfirmation = await signInWithPhoneNumber(auth, phone, recaptchaVerifier);
          document.getElementById('phone-otp-box')?.classList.remove('hidden');
          document.getElementById('send-phone-code')?.classList.add('hidden');
          showAuthMessage('SMS sent. Enter the 6-digit verification code.', false);
        } catch (error) {
          if (recaptchaVerifier) {
            try { await recaptchaVerifier.clear(); } catch (_) {}
            recaptchaVerifier = null;
          }
          showAuthMessage(friendlyAuthError(error));
        }
      };

      window.verifyPhoneCode = async function () {
        try {
          const code = document.getElementById('reg-phone-otp')?.value.trim() || '';
          if (!phoneConfirmation || !/^\d{6}$/.test(code)) throw new Error('Enter the 6-digit SMS code first.');
          authFlowInProgress = true;
          const result = await phoneConfirmation.confirm(code);
          phoneConfirmation = null;
          await finishSignIn(result.user);
        } catch (error) {
          authFlowInProgress = false;
          showAuthMessage(friendlyAuthError(error));
        }
      };

      async function socialSignIn(provider) {
        if (authFlowInProgress) return;
        authFlowInProgress = true;
        try {
          const result = await signInWithPopup(auth, provider);
          await finishSignIn(result.user);
        } catch (error) {
          authFlowInProgress = false;
          showAuthMessage(friendlyAuthError(error));
        }
      }
      window.signInWithGoogle = () => socialSignIn(new GoogleAuthProvider());
      window.signInWithFacebook = () => socialSignIn(new FacebookAuthProvider());

      window.showUnauthenticatedScreen = function () {
        if (!authFlowInProgress) window.navigateTo?.('login');
      };

      onAuthStateChanged(auth, async user => {
        // Firebase is the source of truth; show login only after auth confirms no session.
        if (!user) { window.showUnauthenticatedScreen?.(); return; }
        // Do not race the registration success screen while a user is signing up.
        if (authFlowInProgress) return;
        let profileId;
        try { profileId = await getPublicProfileId(user.uid); }
        catch (error) { console.error('Profile ID allocation failed:', error); return; }
        const walletBalance = await getAccountBalance(profileId);
        const account = {
          uid: user.uid, id: profileId, profileId: profileId,
          email: user.email || '', phone: user.phoneNumber || '',
          displayName: user.displayName || '', balance: walletBalance,
          authProvider: user.isAnonymous ? 'oneclick' : (user.providerData?.[0]?.providerId || 'firebase')
        };
        localStorage.setItem('smbet_gw_user', JSON.stringify(account));
        window.setCurrentUserFromFirebase?.(account);
        window.connectPlayerWallet?.(account);
        if (typeof window.enterApp === 'function') {
          window.enterApp(account, false);
        }
      });

      function showLoginAuthMessage(message, isError = true) {
        const box = document.getElementById('login-auth-message');
        if (!box) return;
        box.textContent = message;
        box.className = 'rounded-lg px-3 py-2.5 text-xs font-bold ' +
          (isError ? 'bg-rose-50 text-rose-700 border border-rose-200' : 'bg-emerald-50 text-emerald-700 border border-emerald-200');
        box.classList.remove('hidden');
      }

      async function enterAfterLogin(user) {
        const profileId = await getPublicProfileId(user.uid);
        const walletBalance = await getAccountBalance(profileId);
        const account = {
          uid: user.uid, id: profileId, profileId,
          email: user.email || '', phone: user.phoneNumber || '',
          displayName: user.displayName || '', balance: walletBalance,
          authProvider: user.isAnonymous ? 'oneclick' : (user.providerData?.[0]?.providerId || 'firebase')
        };
        localStorage.setItem('smbet_gw_user', JSON.stringify(account));
        window.setCurrentUserFromFirebase?.(account);
        window.connectPlayerWallet?.(account);
        authFlowInProgress = false;
        window.enterApp?.(account, true);
      }

      window.completeSecurityItemFirebase = async function (key) {
        const user = auth.currentUser;
        if (!user) return;
        let verifier = null;
        try {
          if (key === 'password30') {
            if (!user.email) throw new Error('A password-based account is required. Link an email first.');
            const currentPassword = prompt('Current password:');
            if (!currentPassword) return;
            const newPassword = prompt('New password (at least 6 characters):');
            if (!newPassword || newPassword.length < 6) throw new Error('New password must contain at least 6 characters.');
            await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, currentPassword));
            await updatePassword(user, newPassword);
            alert('Firebase password updated successfully.');
          } else if (key === 'twofa') {
            if (user.isAnonymous) throw new Error('Link a recovery method before enabling 2FA.');
            const phoneNumber = prompt('Enter phone number with country code (e.g. +94771234567):');
            if (!phoneNumber || !/^\+[1-9]\d{7,14}$/.test(phoneNumber)) throw new Error('Valid international phone number required.');
            const session = await multiFactor(user).getSession();
            verifier = new RecaptchaVerifier(auth, 'security-recaptcha', { size: 'invisible' });
            const provider = new PhoneAuthProvider(auth);
            const verificationId = await provider.verifyPhoneNumber({ phoneNumber, session }, verifier);
            const code = prompt('Enter the SMS verification code:');
            if (!code || !/^\d{6}$/.test(code)) throw new Error('Valid 6-digit SMS code required.');
            const credential = PhoneAuthProvider.credential(verificationId, code);
            await multiFactor(user).enroll(PhoneMultiFactorGenerator.assertion(credential), 'Phone number');
            alert('Firebase multi-factor authentication enabled.');
          } else {
            alert('This item is not a Firebase authentication factor and cannot be marked complete here.');
          }
        } catch (error) {
          alert(error?.message || 'Security update failed.');
        } finally {
          if (verifier) { try { await verifier.clear(); } catch (_) {} }
        }
      };

      window.linkGuestWithEmail = async function () {
        const user = auth.currentUser;
        if (!user?.isAnonymous) { showLoginAuthMessage('Sign in as a guest first to link this account.'); return; }
        const email = prompt('Email address for account recovery:');
        const password = prompt('Create a password (at least 6 characters):');
        if (!email || !email.includes('@') || !password || password.length < 6) {
          showLoginAuthMessage('Enter a valid email and password with at least 6 characters.'); return;
        }
        try {
          const credential = EmailAuthProvider.credential(email, password);
          const result = await linkWithCredential(user, credential);
          await enterAfterLogin(result.user);
          showLoginAuthMessage('Guest account linked. You can now sign in on another device with this email and password.', false);
        } catch (error) { showLoginAuthMessage(friendlyAuthError(error)); }
      };

      window.loginOneClick = async function () {
        if (authFlowInProgress) return;
        authFlowInProgress = true;
        try {
          // If a guest is already signed in on this browser, resume that same guest account.
          const existing = auth.currentUser;
          if (existing && existing.isAnonymous) {
            await enterAfterLogin(existing);
            return;
          }
          const result = await signInAnonymously(auth);
          await enterAfterLogin(result.user);
        } catch (error) {
          authFlowInProgress = false;
          showLoginAuthMessage(friendlyAuthError(error));
        }
      };

      window.handleLoginFirebase = async function (event) {
        event.preventDefault();
        if (authFlowInProgress) return;
        authFlowInProgress = true;
        try {
          const email = document.getElementById('login-id')?.value.trim() || '';
          const password = document.getElementById('login-pass')?.value || '';
          if (!email.includes('@')) throw new Error('Please log in with the email address used when registering. Profile ID or username login needs a secure server-side account lookup.');
          const remember = document.getElementById('remember-me')?.checked;
          await setPersistence(auth, remember ? browserLocalPersistence : browserSessionPersistence);
          const result = await signInWithEmailAndPassword(auth, email, password);
          await enterAfterLogin(result.user);
        } catch (error) {
          authFlowInProgress = false;
          const box = document.getElementById('login-error-box');
          const msg = document.getElementById('login-error-text');
          if (msg) msg.textContent = friendlyAuthError(error);
          if (box) box.classList.remove('hidden');
        }
      };

      window.handleLogin = event => window.handleLoginFirebase(event);

      let loginPhoneConfirmation = null;
      let loginRecaptchaVerifier = null;
      window.sendLoginPhoneCode = async function () {
        try {
          const phone = document.getElementById('login-phone')?.value.trim() || '';
          if (!/^\+[1-9]\d{7,14}$/.test(phone)) throw new Error('Enter the phone number with country code, e.g. +94771234567.');
          if (loginRecaptchaVerifier) {
            try { await loginRecaptchaVerifier.clear(); } catch (_) {}
            loginRecaptchaVerifier = null;
          }
          loginRecaptchaVerifier = new RecaptchaVerifier(auth, 'login-recaptcha-container', { size: 'normal' });
          loginPhoneConfirmation = await signInWithPhoneNumber(auth, phone, loginRecaptchaVerifier);
          document.getElementById('login-phone-otp-box')?.classList.remove('hidden');
          document.getElementById('login-send-phone-code')?.classList.add('hidden');
          showLoginAuthMessage('SMS sent. Enter the 6-digit verification code.', false);
        } catch (error) {
          if (loginRecaptchaVerifier) { try { await loginRecaptchaVerifier.clear(); } catch (_) {} loginRecaptchaVerifier = null; }
          showLoginAuthMessage(friendlyAuthError(error));
        }
      };

      window.verifyLoginPhoneCode = async function () {
        if (authFlowInProgress) return;
        try {
          const code = document.getElementById('login-phone-otp')?.value.trim() || '';
          if (!loginPhoneConfirmation || !/^\d{6}$/.test(code)) throw new Error('Enter the 6-digit SMS code first.');
          authFlowInProgress = true;
          const result = await loginPhoneConfirmation.confirm(code);
          loginPhoneConfirmation = null;
          await enterAfterLogin(result.user);
        } catch (error) {
          authFlowInProgress = false;
          showLoginAuthMessage(friendlyAuthError(error));
        }
      };

      window.loginWithGoogle = async function () {
        if (authFlowInProgress) return;
        authFlowInProgress = true;
        try { const result = await signInWithPopup(auth, new GoogleAuthProvider()); await enterAfterLogin(result.user); }
        catch (error) { authFlowInProgress = false; showLoginAuthMessage(friendlyAuthError(error)); }
      };
      window.loginWithFacebook = async function () {
        if (authFlowInProgress) return;
        authFlowInProgress = true;
        try { const result = await signInWithPopup(auth, new FacebookAuthProvider()); await enterAfterLogin(result.user); }
        catch (error) { authFlowInProgress = false; showLoginAuthMessage(friendlyAuthError(error)); }
      };

      window.sendPasswordReset = async function () {
        const email = document.getElementById('login-id')?.value.trim() || '';
        if (!email.includes('@')) { showLoginAuthMessage('Enter your registered email address first.'); return; }
        try {
          await sendPasswordResetEmail(auth, email);
          showLoginAuthMessage('Password reset email sent. Check your inbox.', false);
        } catch (error) { showLoginAuthMessage(friendlyAuthError(error)); }
      };

      window.logoutFirebase = async function () {
        await signOut(auth);
        localStorage.removeItem('smbet_gw_user');
        window.setCurrentUserFromFirebase?.(null);
      };
    