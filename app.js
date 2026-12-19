
        const DEFAULT_STARTING_BALANCE = 0.00;
        let currentRegTab = 'oneclick'; window.currentRegTab = currentRegTab;
        let currentUser = null; window.setCurrentUserFromFirebase = (user) => { currentUser = user; window.currentUser = user; };
        function saveCurrentUserBalance() {
            if (!currentUser) return;
            currentUser.balance = Number(currentUser.balance) || 0;
            localStorage.setItem('smbet_gw_user', JSON.stringify(currentUser));
            const save = window.persistPlayerBalanceToFirebase;
            if (typeof save === 'function') {
                save(currentUser.balance).catch(error => {
                    console.error('Player balance Firestore sync failed:', error);
                    showNotFoundCard('Balance sync failed. Please check your connection.');
                });
            }
            updateBalancesUI();
        }
        window.applyRemotePlayerBalance = (balance, profileId) => {
            if (!currentUser || String(currentUser.id) !== String(profileId)) return;
            currentUser.balance = Number(balance);
            localStorage.setItem('smbet_gw_user', JSON.stringify(currentUser));
            updateBalancesUI();
        };
        let myAviatorHistory = JSON.parse(localStorage.getItem('smbet_my_aviator_history')) || [];
        let myCrashHistory = JSON.parse(localStorage.getItem('smbet_my_crash_history')) || [];
        let activeMiniGame = 'Crash';
        let selectedCarLane = 1;
        let miniGameBusy = false;
        let currentTheme = localStorage.getItem('smbet_theme_mode') || 'light';
        let notFoundTimer = null;

        // Aviator state
        let avPhase = 'flying';
        let avMult = 1.00;
        let avCrashAt = 1.25;
        let avFlightTimer = null;
        let avWaitTimer = null;
        let avBets = { 1: null, 2: null };

        // Crash game engine state
        let crashEngineTimer = null;
        let crashPhase = 'loading';
        let crashLoadPct = 0;
        let crashCountdownSec = 6;
        let crashMult = 1.00;
        let crashCrashPoint = 1.45;
        let crashExtraSlotVisible = false;
        let crashSlots = {
            1: { queuedAmt: null, activeAmt: null, cashed: false, auto: false },
            2: { queuedAmt: null, activeAmt: null, cashed: false, auto: false },
            3: { queuedAmt: null, activeAmt: null, cashed: false, auto: false }
        };
        let crashLiveBetsRows = [];
        let crashTotalBetsSum = 94847.34;
        let crashTotalWinsSum = 0;
        let crashBetsCountNum = 186;

        // Plinko (BGaming) state
        let plinkoSplashTimer = null;
        let plinkoAutoTimer = null;
        let plinkoLines = 8;
        let plinkoRisk = 'Normal';
        let plinkoBetMode = 'Manual';
        let plinkoBetAmount = 200.00;
        let plinkoSoundOn = true;
        let plinkoLastWin = null;

        // Apple Of Fortune (8x5 Wood Board) state
        const AOF_ROW_MULTS = [1.23, 1.54, 1.93, 2.41, 4.02, 6.70, 11.18, 27.97];
        const AOF_COLS = 5;
        let aofStake = 200;
        let aofActive = false;
        let aofCurrentRow = 0;
        let aofRowBoards = [];
        let aofPickedCols = [];
        let aofAutoEnabled = false;
        let aofAutoTimer = null;
        let aofSoundOn = true;

        // Under Or Over 7 state
        const U7_ODDS = { over: 2.3, equal: 5.8, under: 2.3 };
        const U7_PRESET_STAKES = [100, 200, 500, 1000, 2500, 5000];
        let u7Choice = null; // 'over' | 'equal' | 'under'
        let u7Stake = 200;
        let u7PresetIndex = 1;
        let u7Die1 = 4;
        let u7Die2 = 1;
        let u7Rolling = false;

        window.onload = () => {
            setThemeMode(currentTheme);
            updateMenuIdentityUI();
            renderSecurityUI();
            renderWithdrawalRequestsUI();
            // Firebase onAuthStateChanged selects the initial screen after auth resolves.
        };

        // ==================== RELIABLE CLIPBOARD COPY ====================
        function copyToClipboardReliable(text) {
            if (!text) return Promise.resolve(false);
            if (navigator.clipboard && window.isSecureContext) {
                return navigator.clipboard.writeText(text)
                    .then(() => true)
                    .catch(() => fallbackExecCommandCopy(text));
            }
            return Promise.resolve(fallbackExecCommandCopy(text));
        }

        function fallbackExecCommandCopy(text) {
            try {
                const ta = document.createElement('textarea');
                ta.value = text;
                ta.setAttribute('readonly', '');
                ta.style.position = 'fixed';
                ta.style.top = '0';
                ta.style.left = '0';
                ta.style.opacity = '0';
                ta.style.pointerEvents = 'none';
                document.body.appendChild(ta);
                ta.focus();
                ta.select();
                ta.setSelectionRange(0, text.length);
                const ok = document.execCommand('copy');
                document.body.removeChild(ta);
                return Boolean(ok);
            } catch (err) {
                return false;
            }
        }

        function copyText(elementId, btnEl = null) {
            const el = document.getElementById(elementId);
            const text = el ? el.innerText.trim() : '';
            if (!text) return;

            copyToClipboardReliable(text).then((copied) => {
                if (btnEl) {
                    const labelSpan = btnEl.querySelector('span');
                    const original = labelSpan ? labelSpan.innerText : 'Copy';
                    if (labelSpan) labelSpan.innerText = copied ? 'Copied!' : 'Failed';
                    btnEl.classList.add('bg-emerald-50', 'border-emerald-300', 'text-emerald-700');
                    setTimeout(() => {
                        if (labelSpan) labelSpan.innerText = original;
                        btnEl.classList.remove('bg-emerald-50', 'border-emerald-300', 'text-emerald-700');
                    }, 1500);
                }
            });
        }

        function copyRawCodeString(codeStr, btnEl = null) {
            copyToClipboardReliable(codeStr).then((copied) => {
                if (btnEl) {
                    const orig = btnEl.innerHTML;
                    btnEl.innerHTML = copied ? '<i class="fas fa-check mr-1"></i>Copied!' : '<i class="fas fa-times mr-1"></i>Failed';
                    setTimeout(() => { btnEl.innerHTML = orig; }, 1500);
                }
            });
        }

        // ==================== BOTTOM "NOT FOUND" CARD ====================
        function showNotFoundCard(label = '') {
            clearTimeout(notFoundTimer);
            const toast = document.getElementById('not-found-toast');
            const detail = document.getElementById('not-found-detail');
            if (detail) {
                detail.innerText = label ? `${label} — Not found` : 'Requested resource not found';
            }
            toast.classList.remove('toast-hidden');
            toast.classList.add('toast-visible');
            notFoundTimer = setTimeout(() => {
                hideNotFoundCard();
            }, 2400);
        }

        function hideNotFoundCard() {
            clearTimeout(notFoundTimer);
            const toast = document.getElementById('not-found-toast');
            toast.classList.remove('toast-visible');
            toast.classList.add('toast-hidden');
        }

        // ==================== WITHDRAW FUNDS SYSTEM ====================
        function getWithdrawalsStorageKey() {
            return currentUser ? `smbet_withdrawals_${currentUser.id}` : 'smbet_withdrawals_guest';
        }

        function loadWithdrawalsList() {
            return JSON.parse(localStorage.getItem(getWithdrawalsStorageKey())) || [];
        }

        function saveWithdrawalsList(list) {
            localStorage.setItem(getWithdrawalsStorageKey(), JSON.stringify(list));
            if (typeof window.saveWithdrawalToFirebase === 'function' && currentUser) {
                list.forEach(req => window.saveWithdrawalToFirebase(req).catch(error => console.error('Withdrawal cloud save failed:', error)));
            }
        }

        function isPersonalProfileCompleted() {
            const profile = loadProfileData();
            const first = (profile.firstName || '').trim();
            const last = (profile.lastName || '').trim();
            return Boolean(first && last);
        }

        async function openWithdrawScreen() {
            if (!currentUser) {
                navigateTo('register');
                return;
            }
            syncWithdrawFormDefaults();
            navigateTo('withdraw');
            try {
                const remoteRequests = await window.loadWithdrawalsFromFirebase?.();
                if (Array.isArray(remoteRequests)) {
                    localStorage.setItem(getWithdrawalsStorageKey(), JSON.stringify(remoteRequests));
                }
            } catch (error) {
                console.error('Withdrawal cloud load failed:', error);
                showNotFoundCard('Could not sync withdrawal history from Firebase.');
            }
            renderWithdrawalRequestsUI();
            updateBalancesUI();
        }

        function syncWithdrawFormDefaults() {
            const profile = loadProfileData();
            const citySelect = document.getElementById('wd-city');
            if (citySelect && profile.city) {
                const exists = Array.from(citySelect.options).some(opt => opt.value === profile.city);
                if (!exists) {
                    const opt = document.createElement('option');
                    opt.value = profile.city;
                    opt.text = profile.city;
                    citySelect.prepend(opt);
                }
                citySelect.value = profile.city;
            }

            const alertBox = document.getElementById('withdraw-profile-alert');
            if (alertBox) {
                alertBox.classList.toggle('hidden', isPersonalProfileCompleted());
            }
        }

        function setWithdrawAmt(val) {
            const inp = document.getElementById('wd-amount');
            if (inp) inp.value = val;
        }

        function handleWithdrawalSubmit(e) {
            e.preventDefault();
            if (!currentUser) {
                navigateTo('register');
                return;
            }

            const amt = parseFloat(document.getElementById('wd-amount').value);
            const city = document.getElementById('wd-city').value.trim();
            const agent = document.getElementById('wd-agent').value.trim();

            if (isNaN(amt) || amt < 500) {
                showNotFoundCard('Minimum withdrawal is 500 LKR');
                return;
            }
            if (parseFloat(currentUser.balance) < amt) {
                showNotFoundCard('Insufficient balance for withdrawal');
                return;
            }

            const profileCompleted = isPersonalProfileCompleted();
            const now = new Date();
            const dateStr = `${now.toLocaleDateString('en-GB')} ${now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
            const code = profileCompleted
                ? 'WD-' + Math.floor(100000 + Math.random() * 900000)
                : null;

            const list = loadWithdrawalsList();
            const newReq = {
                id: 'REQ' + Date.now().toString().slice(-6),
                amount: parseFloat(amt.toFixed(2)),
                date: dateStr,
                city: city || 'Colombo',
                agent: agent || 'Agent Kasun — Colombo & West',
                status: profileCompleted ? 'PENDING' : 'NEEDS_PROFILE',
                rejectReason: profileCompleted ? '' : 'Personal Profile Incomplete (First & Last Name required)',
                code: code
            };

            if (profileCompleted) {
                currentUser.balance = parseFloat((parseFloat(currentUser.balance) - amt).toFixed(2));
                localStorage.setItem('smbet_gw_user', JSON.stringify(currentUser));
                updateBalancesUI();
            }

            list.unshift(newReq);
            saveWithdrawalsList(list);
            renderWithdrawalRequestsUI();
            document.getElementById('wd-amount').value = '';

            if (!profileCompleted) {
                openRejectedRequestModal(newReq);
            }
        }

        function renderWithdrawalRequestsUI() {
            const list = loadWithdrawalsList();
            const container = document.getElementById('withdraw-requests-list');
            const countEl = document.getElementById('withdraw-req-count');
            const badgeEl = document.getElementById('menu-withdraw-badge');

            if (countEl) countEl.innerText = `${list.length} ${list.length === 1 ? 'request' : 'requests'}`;
            if (badgeEl) badgeEl.innerText = String(list.length);

            if (!container) return;

            if (list.length === 0) {
                container.innerHTML = `
                    <div class="bg-white rounded-xl p-4 border border-slate-200 text-center text-xs text-slate-400 font-semibold">
                        No withdrawal requests submitted yet.
                    </div>
                `;
                return;
            }

            container.innerHTML = list.map(req => {
                const isRejected = req.status === 'REJECTED';
                const needsProfile = req.status === 'NEEDS_PROFILE' || (!isPersonalProfileCompleted() && req.status === 'PENDING');
                const statusBadge = isRejected
                    ? `<span class="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase bg-rose-100 text-rose-700 border border-rose-200">REJECTED</span>`
                    : needsProfile
                    ? `<span class="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase bg-orange-100 text-orange-800 border border-orange-200">PROFILE REQUIRED</span>`
                    : `<span class="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase bg-amber-100 text-amber-800 border border-amber-200">${req.status}</span>`;

                const actionBtnHtml = isRejected
                    ? `<button type="button" onclick="handleGetCodeClick('${req.id}')" class="w-full py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black uppercase tracking-wider shadow flex items-center justify-center space-x-1.5 transition active:scale-[0.98]">
                           <i class="fas fa-ban text-xs"></i>
                           <span>REJECTED (No Code)</span>
                       </button>`
                    : needsProfile
                    ? `<button type="button" onclick="handleGetCodeClick('${req.id}')" class="w-full py-2.5 rounded-xl bg-orange-500 text-white text-xs font-black uppercase tracking-wider shadow">Complete profile to continue</button>`
                    : `<button type="button" onclick="handleGetCodeClick('${req.id}')" class="w-full py-2.5 rounded-xl sm-lime-btn text-white text-xs font-black uppercase tracking-wider shadow flex items-center justify-center space-x-1.5 transition active:scale-[0.98]">
                           <i class="fas fa-key text-xs"></i>
                           <span>Get Code</span>
                       </button>`;

                return `
                    <div class="bg-white rounded-2xl p-3.5 border ${isRejected ? 'border-rose-300' : 'border-blue-200'} shadow-sm space-y-3 pop-animate">
                        <div class="flex items-start justify-between gap-2">
                            <div>
                                <span class="text-[10px] font-extrabold text-slate-400 uppercase block">Withdrawal Amount</span>
                                <span class="text-lg font-black text-[#0b223d]">${parseFloat(req.amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} LKR</span>
                            </div>
                            <div class="text-right space-y-1">
                                ${statusBadge}
                                <span class="block text-[11px] font-semibold text-slate-500"><i class="far fa-clock mr-1"></i>${req.date}</span>
                            </div>
                        </div>

                        <div class="bg-slate-50 rounded-xl p-2.5 border border-slate-100 text-xs space-y-1">
                            <div class="flex justify-between">
                                <span class="text-slate-500 font-semibold">Requested Agent:</span>
                                <span class="font-extrabold text-[#144374] text-right">${req.agent}</span>
                            </div>
                            <div class="flex justify-between">
                                <span class="text-slate-500 font-semibold">City:</span>
                                <span class="font-bold text-slate-700">${req.city}</span>
                            </div>
                        </div>

                        ${actionBtnHtml}
                    </div>
                `;
            }).join('');
        }

        function handleGetCodeClick(reqId) {
            const list = loadWithdrawalsList();
            const req = list.find(item => item.id === reqId);
            if (!req) return;

            if (req.status === 'REJECTED') {
                openRejectedRequestModal(req);
                return;
            }

            if (!req.code) {
                req.code = 'WD-' + Math.floor(100000 + Math.random() * 900000);
                saveWithdrawalsList(list);
            }

            openWithdrawCodeSuccessModal(req);
        }

        function openWithdrawCodeSuccessModal(req) {
            const header = document.getElementById('wd-modal-header');
            const title = document.getElementById('wd-modal-title');
            const icon = document.getElementById('wd-modal-icon');
            const body = document.getElementById('wd-modal-body');

            header.className = 'sm-blue-dark text-white px-4 py-3.5 flex justify-between items-center';
            icon.className = 'fas fa-key text-amber-300';
            title.innerText = 'AGENT WITHDRAWAL CODE';

            body.innerHTML = `
                <div class="w-14 h-14 mx-auto rounded-full bg-emerald-50 border border-emerald-200 text-emerald-600 flex items-center justify-center text-2xl">
                    <i class="fas fa-shield-alt"></i>
                </div>
                <div class="space-y-1">
                    <p class="text-xs font-bold text-slate-500">Send this code to <strong class="text-[#144374]">${req.agent}</strong></p>
                    <div class="bg-blue-50 border border-blue-200 rounded-xl py-3 px-4 mt-2 flex items-center justify-between">
                        <span id="wd-generated-code-val" class="text-xl font-black tracking-widest text-[#0b223d] select-all">${req.code}</span>
                        <button type="button" onclick="copyRawCodeString('${req.code}', this)" class="bg-white border border-blue-200 text-[#144374] text-xs font-extrabold px-3 py-1.5 rounded-lg shadow-sm">
                            <i class="far fa-copy mr-1"></i>Copy
                        </button>
                    </div>
                </div>
                <div class="text-xs text-slate-500 bg-slate-50 rounded-xl p-2.5 border border-slate-100 text-left space-y-1">
                    <div class="flex justify-between"><span>Amount:</span><strong class="text-slate-800">${parseFloat(req.amount).toFixed(2)} LKR</strong></div>
                    <div class="flex justify-between"><span>City:</span><strong class="text-slate-800">${req.city}</strong></div>
                    <div class="flex justify-between"><span>Date:</span><strong class="text-slate-800">${req.date}</strong></div>
                </div>
                <button type="button" onclick="closeWithdrawCodeModal()" class="w-full sm-lime-btn text-white font-black py-3 rounded-xl shadow text-xs uppercase tracking-wider">
                    Done
                </button>
            `;

            document.getElementById('withdraw-code-modal').classList.remove('hidden');
        }

        function openRejectedRequestModal(req) {
            const header = document.getElementById('wd-modal-header');
            const title = document.getElementById('wd-modal-title');
            const icon = document.getElementById('wd-modal-icon');
            const body = document.getElementById('wd-modal-body');

            header.className = 'bg-rose-700 text-white px-4 py-3.5 flex justify-between items-center';
            icon.className = 'fas fa-times-circle text-rose-200';
            title.innerText = 'WITHDRAWAL REJECTED';

            body.innerHTML = `
                <div class="w-16 h-16 mx-auto rounded-full bg-rose-50 border-2 border-rose-200 text-rose-600 flex items-center justify-center text-3xl">
                    <i class="fas fa-user-lock"></i>
                </div>
                <div class="space-y-1.5">
                    <span class="inline-block text-[10px] font-black uppercase tracking-widest bg-rose-100 text-rose-700 px-2.5 py-0.5 rounded-full">
                        NO CODE GENERATED
                    </span>
                    <h4 class="text-base font-black text-rose-700">Personal Profile Not Completed</h4>
                    <p class="text-xs text-slate-600 leading-relaxed">
                        Your withdrawal request for <strong>${parseFloat(req.amount).toFixed(2)} LKR</strong> (${req.agent}) was <strong>REJECTED</strong> because your Personal Profile is incomplete. A withdrawal code cannot be issued until your profile is saved.
                    </p>
                </div>
                <button type="button" onclick="closeWithdrawCodeModal(); openPersonalProfileScreen();" class="w-full bg-rose-600 hover:bg-rose-700 text-white font-black py-3 rounded-xl shadow text-xs uppercase tracking-wider">
                    Go To Personal Profile
                </button>
            `;

            document.getElementById('withdraw-code-modal').classList.remove('hidden');
        }

        function closeWithdrawCodeModal() {
            document.getElementById('withdraw-code-modal').classList.add('hidden');
        }

        // Security status comes from Firebase Authentication, not browser storage.
        function loadSecurityData() {
            const user = window.smbetFirebaseAuth?.currentUser;
            const providers = user?.providerData || [];
            return {
                password30: false, question: false,
                twofa: !!(user && !user.isAnonymous && user.multiFactor?.enrolledFactors?.length),
                phoneLinked: !!user?.phoneNumber, phoneNumber: user?.phoneNumber || '',
                emailLogin: !!user?.email && providers.some(p => p.providerId === 'password')
            };
        }
        function setSecurityRowBadge(key, completed, extraLabel = '') {
            const el = document.getElementById('sec-status-' + key);
            if (!el) return;
            if (completed) {
                el.className = 'text-xs font-extrabold text-emerald-600 flex items-center space-x-1 shrink-0';
                el.innerHTML = `<span>${extraLabel || 'Verified'}</span><i class="far fa-check-circle text-sm"></i>`;
            } else {
                el.className = 'text-xs font-extrabold text-rose-500 flex items-center space-x-1 shrink-0';
                el.innerHTML = '<i class="fas fa-exclamation-circle text-sm"></i>';
            }
        }
        function renderSecurityUI() {
            const sec = loadSecurityData();
            const keys = ['password30', 'question', 'twofa', 'phoneLinked', 'emailLogin'];
            const completedCount = keys.reduce((n, k) => n + (sec[k] ? 1 : 0), 0);
            setSecurityRowBadge('password30', sec.password30);
            setSecurityRowBadge('question', sec.question);
            setSecurityRowBadge('twofa', sec.twofa, 'Enabled');
            setSecurityRowBadge('phone', sec.phoneLinked, 'Verified');
            setSecurityRowBadge('emailLogin', sec.emailLogin, 'Enabled');
            const phoneSub = document.getElementById('sec-linked-phone-sub');
            if (phoneSub) {
                if (sec.phoneLinked) { phoneSub.innerText = `Verified: ${sec.phoneNumber}`; phoneSub.classList.remove('hidden'); }
                else phoneSub.classList.add('hidden');
            }
            const score = document.getElementById('sec-score-text'); if (score) score.innerText = `${completedCount}/5`;
            const menu = document.getElementById('menu-security-score'); if (menu) menu.innerText = `${completedCount}/5`;
            const circle = document.getElementById('sec-progress-circle');
            if (circle) { const c = 2 * Math.PI * 26; circle.setAttribute('stroke-dashoffset', (c * (1 - completedCount / 5)).toFixed(2)); }
        }
        function openSecurityScreen() {
            if (!currentUser) { showNotFoundCard('Security'); return; }
            renderSecurityUI(); navigateTo('security');
        }
        async function completeSecurityItem(key) {
            if (typeof window.completeSecurityItemFirebase !== 'function') {
                alert('Firebase Authentication is still loading. Please try again.');
                return;
            }
            await window.completeSecurityItemFirebase(key);
            renderSecurityUI();
        }
        function openLinkPhoneModal() {
            if (!currentUser) return;
            document.getElementById('link-phone-input').value = currentUser.phone || '';
            document.getElementById('link-phone-modal').classList.remove('hidden');
        }
        function closeLinkPhoneModal() { document.getElementById('link-phone-modal').classList.add('hidden'); }
        function saveLinkedPhone(e) {
            e.preventDefault();
            alert('අංකයක් ඇතුළත් කිරීම පමණක් phone verification නොවේ. Firebase Authentication වෙතින් OTP verify කර credential එක link කළ පසුව පමණක් මෙය Verified වේ.');
            closeLinkPhoneModal(); renderSecurityUI();
        }

        // ==================== PERSONAL PROFILE & MENU IDENTITY ====================
        function getProfileStorageKey() {
            return currentUser ? `smbet_profile_${currentUser.id}` : 'smbet_profile_guest';
        }

        function loadProfileData() {
            return JSON.parse(localStorage.getItem(getProfileStorageKey())) || {};
        }

        function getFullNameFromProfile(profile) {
            const first = (profile.firstName || '').trim();
            const last = (profile.lastName || '').trim();
            const combined = `${first} ${last}`.trim();
            return combined || (currentUser ? currentUser.id : 'SMBET Player');
        }

        function updateMenuIdentityUI() {
            const profile = loadProfileData();
            const fullName = getFullNameFromProfile(profile);
            const idText = currentUser ? currentUser.id : 'Guest';

            const nameEl = document.getElementById('menu-user-fullname');
            const idEl = document.getElementById('menu-user-id-line');
            const badgeEl = document.getElementById('menu-profile-badge');

            if (nameEl) nameEl.innerText = fullName;
            if (idEl) idEl.innerText = `ID: ${idText}`;
            if (badgeEl) {
                badgeEl.classList.toggle('hidden', isPersonalProfileCompleted());
            }
        }

        const PROFILE_SELECT_OPTIONS = {
            sex: ['Male', 'Female', 'Other', 'Prefer not to say'],
            docType: ['National ID Card (NIC)', 'Passport', 'Driving License'],
            region: ['Western Province', 'Central Province', 'Southern Province', 'Northern Province', 'Eastern Province', 'North Western Province', 'North Central Province', 'Uva Province', 'Sabaragamuwa Province'],
            city: ['Colombo', 'Dehiwala-Mount Lavinia', 'Moratuwa', 'Negombo', 'Gampaha', 'Kalutara', 'Kandy', 'Matale', 'Nuwara Eliya', 'Galle', 'Matara', 'Hambantota', 'Jaffna', 'Kilinochchi', 'Mannar', 'Vavuniya', 'Mullaitivu', 'Batticaloa', 'Ampara', 'Trincomalee', 'Kurunegala', 'Puttalam', 'Anuradhapura', 'Polonnaruwa', 'Badulla', 'Monaragala', 'Ratnapura', 'Kegalle']
        };
        function initProfileDobSelects(value = '') {
            const dayEl = document.getElementById('prof-dob-day');
            const monthEl = document.getElementById('prof-dob-month');
            const yearEl = document.getElementById('prof-dob-year');
            if (!dayEl || !monthEl || !yearEl) return;
            const months = ['January','February','March','April','May','June','July','August','September','October','November','December'];
            monthEl.innerHTML = '<option value="">Month</option>' + months.map((m,i)=>`<option value="${String(i+1).padStart(2,'0')}">${m}</option>`).join('');
            const currentYear = new Date().getFullYear();
            yearEl.innerHTML = '<option value="">Year</option>' + Array.from({length: currentYear-1899},(_,i)=>currentYear-i).map(y=>`<option value="${y}">${y}</option>`).join('');
            const parts = /^\d{4}-\d{2}-\d{2}$/.test(value || '') ? value.split('-') : ['', '', ''];
            yearEl.value = parts[0] || '';
            monthEl.value = parts[1] || '';
            refreshProfileDobDays(parts[2] || '');
            dayEl.value = parts[2] || '';
            updateProfileDobValue();
            dayEl.onchange = updateProfileDobValue;
            monthEl.onchange = () => { refreshProfileDobDays(); updateProfileDobValue(); };
            yearEl.onchange = () => { refreshProfileDobDays(); updateProfileDobValue(); };
        }
        function refreshProfileDobDays(selectedDay = '') {
            const dayEl = document.getElementById('prof-dob-day');
            const month = Number(document.getElementById('prof-dob-month').value);
            const year = Number(document.getElementById('prof-dob-year').value);
            const maxDays = month ? new Date(year || 2000, month, 0).getDate() : 31;
            const previous = selectedDay || dayEl.value;
            dayEl.innerHTML = '<option value="">Day</option>' + Array.from({length:maxDays},(_,i)=>i+1).map(d=>`<option value="${String(d).padStart(2,'0')}">${d}</option>`).join('');
            if (previous && Number(previous) <= maxDays) dayEl.value = String(previous).padStart(2,'0');
        }
        function updateProfileDobValue() {
            const day = document.getElementById('prof-dob-day').value;
            const month = document.getElementById('prof-dob-month').value;
            const year = document.getElementById('prof-dob-year').value;
            document.getElementById('prof-dob').value = day && month && year ? `${year}-${month}-${day}` : '';
        }

        const PROFILE_SELECT_META = {
            sex: ['Gender', 'prof-sex', 'prof-sex-label', 'Select gender'],
            docType: ['Document Type', 'prof-doctype', 'prof-doctype-label', 'Choose document type'],
            region: ['Region / Province', 'prof-region', 'prof-region-label', 'Select region / province'],
            city: ['City / Town', 'prof-city', 'prof-city-label', 'Select city / town']
        };
        let activeProfileSelect = null;
        function openProfileSelect(key) {
            const meta = PROFILE_SELECT_META[key]; if (!meta) return;
            activeProfileSelect = key;
            document.getElementById('profile-select-title').textContent = meta[0];
            const current = document.getElementById(meta[1]).value;
            const holder = document.getElementById('profile-select-options');
            holder.innerHTML = '';
            PROFILE_SELECT_OPTIONS[key].forEach(value => {
                const button = document.createElement('button');
                button.type = 'button'; button.className = 'profile-option';
                const label = document.createElement('span'); label.textContent = value;
                const check = document.createElement('i'); check.className = current === value ? 'fas fa-check-circle text-blue-600' : 'far fa-circle text-slate-300';
                button.append(label, check); button.addEventListener('click', () => chooseProfileSelect(key, value)); holder.appendChild(button);
            });
            const modal = document.getElementById('profile-select-modal'); modal.classList.remove('hidden'); modal.classList.add('flex');
        }
        function chooseProfileSelect(key, value) {
            const meta = PROFILE_SELECT_META[key]; if (!meta) return;
            document.getElementById(meta[1]).value = value;
            document.getElementById(meta[2]).textContent = value;
            closeProfileSelect();
        }
        function closeProfileSelect() {
            const modal = document.getElementById('profile-select-modal'); if (modal) { modal.classList.add('hidden'); modal.classList.remove('flex'); }
            activeProfileSelect = null;
        }
        function setProfileSelectValue(key, value) {
            const meta = PROFILE_SELECT_META[key]; if (!meta) return;
            document.getElementById(meta[1]).value = value || '';
            document.getElementById(meta[2]).textContent = value || meta[3];
        }
        // Profile text fields accept normal text but strip emoji / pictographic symbols.
        function cleanProfileText(value) {
            return String(value || '').replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
        }
        function bindProfileEmojiFilter() {
            const form = document.getElementById('personal-profile-form');
            if (!form || form.dataset.emojiFilterBound === '1') return;
            form.dataset.emojiFilterBound = '1';
            form.querySelectorAll('input[type="text"], input[type="email"], input[type="tel"], textarea').forEach(field => {
                field.addEventListener('input', () => {
                    const cleaned = cleanProfileText(field.value);
                    if (field.value !== cleaned) field.value = cleaned;
                });
                field.addEventListener('paste', () => setTimeout(() => {
                    field.value = cleanProfileText(field.value);
                }, 0));
            });
        }
        function setPersonalProfileLocked(locked) {
            const form = document.getElementById('personal-profile-form');
            if (!form) return;
            form.querySelectorAll('input, select, textarea, button').forEach(control => {
                control.disabled = Boolean(locked);
            });
            const saveButton = form.querySelector('button[type="submit"]');
            if (saveButton) {
                saveButton.disabled = Boolean(locked);
                saveButton.innerHTML = locked
                    ? '<i class="fas fa-lock mr-2"></i>PROFILE LOCKED'
                    : '<i class="fas fa-check-circle mr-2"></i>Save Profile';
                saveButton.classList.toggle('opacity-70', Boolean(locked));
                saveButton.classList.toggle('cursor-not-allowed', Boolean(locked));
            }
            form.classList.toggle('profile-is-locked', Boolean(locked));
            const notice = document.getElementById('profile-lock-notice');
            if (notice) notice.classList.toggle('hidden', !locked);
        }
        async function openPersonalProfileScreen() {
            if (!currentUser) { showNotFoundCard('Personal profile'); return; }
            let profile = loadProfileData();
            try {
                const remoteProfile = await window.loadProfileFromFirebase?.();
                if (remoteProfile) {
                    profile = remoteProfile;
                    localStorage.setItem(getProfileStorageKey(), JSON.stringify(profile));
                } else if (profile.locked && profile.firstName && profile.lastName) {
                    // Migrate an already completed local profile to Firestore once.
                    const migrated = await window.createProfileInFirebase?.(profile);
                    if (migrated?.data) profile = migrated.data;
                }
            } catch (error) {
                console.error('Profile cloud load failed:', error);
                showNotFoundCard('Could not load profile from Firebase. Check your connection and try again.');
                return;
            }
            const profileLocked = Boolean(profile.locked || ((profile.firstName || '').trim() && (profile.lastName || '').trim()));
            if (profileLocked && !profile.locked) {
                profile.locked = true;
                profile.lockedAt = new Date().toISOString();
                try {
                    const migrated = await window.createProfileInFirebase?.(profile);
                    if (migrated?.data) profile = migrated.data;
                } catch (error) {
                    console.error('Profile migration failed:', error);
                    showNotFoundCard('Could not sync your profile to Firebase.');
                    return;
                }
                localStorage.setItem(getProfileStorageKey(), JSON.stringify(profile));
            }
            const reg = profile.regDate || currentUser.regDate || currentUser.createdAt || '';
            document.getElementById('prof-reg-date').innerText = reg && typeof reg === 'string' ? reg : '—';
            document.getElementById('prof-country').innerText = profile.country || currentUser.country || '—';
            document.getElementById('prof-phone').value = profile.phone || currentUser.phone || '';
            document.getElementById('prof-email').value = profile.email || currentUser.email || '';
            document.getElementById('prof-lastname').value = profile.lastName || '';
            document.getElementById('prof-firstname').value = profile.firstName || '';
            initProfileDobSelects(profile.dob || '');
            document.getElementById('prof-pob').value = profile.pob || '';
            document.getElementById('prof-docnumber').value = profile.docNumber || '';
            document.getElementById('prof-address').value = profile.address || '';
            setProfileSelectValue('sex', profile.sex || profile.gender || '');
            setProfileSelectValue('docType', profile.docType || '');
            setProfileSelectValue('region', profile.region || '');
            setProfileSelectValue('city', profile.city || '');
            bindProfileEmojiFilter();
            setPersonalProfileLocked(profileLocked);
            navigateTo('profile');
        }

        async function savePersonalProfile(e) {
            e.preventDefault();
            if (!currentUser) return;
            const existing = loadProfileData();
            if (existing.locked || ((existing.firstName || '').trim() && (existing.lastName || '').trim())) {
                setPersonalProfileLocked(true);
                if (typeof showToast === 'function') showToast('Profile is locked and cannot be edited');
                return;
            }
            const updatedProfile = {
                ...existing,
                phone: document.getElementById('prof-phone').value.trim(),
                email: document.getElementById('prof-email').value.trim(),
                lastName: document.getElementById('prof-lastname').value.trim(),
                firstName: document.getElementById('prof-firstname').value.trim(),
                dob: document.getElementById('prof-dob').value,
                pob: document.getElementById('prof-pob').value.trim(),
                sex: document.getElementById('prof-sex').value,
                gender: document.getElementById('prof-sex').value,
                docType: document.getElementById('prof-doctype').value,
                docNumber: document.getElementById('prof-docnumber').value.trim(),
                country: currentUser.country || existing.country || 'Sri Lanka',
                region: document.getElementById('prof-region').value,
                city: document.getElementById('prof-city').value,
                address: cleanProfileText(document.getElementById('prof-address').value.trim()),
                regDate: existing.regDate || currentUser.regDate || new Date().toLocaleDateString('en-GB'),
                locked: true,
                lockedAt: new Date().toISOString()
            };
            ['phone','email','lastName','firstName','pob','docNumber','address'].forEach(key => {
                updatedProfile[key] = cleanProfileText(updatedProfile[key]);
            });
            if (!updatedProfile.firstName || !updatedProfile.lastName) {
                showNotFoundCard('Please enter both first name and last name.');
                return;
            }
            try {
                const result = await window.createProfileInFirebase?.(updatedProfile);
                if (!result) throw new Error('Firebase profile service is not ready. Please refresh and try again.');
                if (!result.created) {
                    const remote = result.data || {};
                    localStorage.setItem(getProfileStorageKey(), JSON.stringify(remote));
                    setPersonalProfileLocked(true);
                    showNotFoundCard('A profile is already saved and locked for this account.');
                    return;
                }
                localStorage.setItem(getProfileStorageKey(), JSON.stringify(updatedProfile));
            } catch (error) {
                console.error('Firebase profile save failed:', error);
                showNotFoundCard('Firebase save failed. Your profile was not locked. Please try again.');
                return;
            }
            if (updatedProfile.firstName && updatedProfile.lastName) {
                const requests = loadWithdrawalsList(); let changed = false;
                requests.forEach(req => { if (req.status === 'NEEDS_PROFILE') { req.status = 'PENDING'; req.rejectReason = ''; req.code = req.code || ('WD-' + Math.floor(100000 + Math.random() * 900000)); changed = true; } });
                if (changed) saveWithdrawalsList(requests);
            }
            updateMenuIdentityUI(); renderWithdrawalRequestsUI();
            setPersonalProfileLocked(true);
            navigateTo('menu');
            if (typeof showToast === 'function') showToast('Profile saved securely to Firebase and locked');
        }

        // ==================== LIGHT & DARK MODE SYSTEM ====================
        function setThemeMode(mode) {
            currentTheme = mode === 'dark' ? 'dark' : 'light';
            localStorage.setItem('smbet_theme_mode', currentTheme);
            document.body.classList.toggle('dark-mode', currentTheme === 'dark');

            const lightBtn = document.getElementById('btn-theme-light');
            const darkBtn = document.getElementById('btn-theme-dark');
            const labelEl = document.getElementById('theme-mode-label');
            const iconEl = document.getElementById('theme-mode-icon');

            if (lightBtn && darkBtn) {
                if (currentTheme === 'dark') {
                    darkBtn.className = 'px-3 py-1 rounded-full bg-[#1d63b8] text-white transition';
                    lightBtn.className = 'px-3 py-1 rounded-full text-slate-300 transition';
                } else {
                    lightBtn.className = 'px-3 py-1 rounded-full bg-[#144374] text-white transition';
                    darkBtn.className = 'px-3 py-1 rounded-full text-slate-700 transition';
                }
            }
            if (labelEl) {
                labelEl.innerText = currentTheme === 'dark' ? 'Dark Mode Active' : 'Light Mode Active';
            }
            if (iconEl) {
                iconEl.className = currentTheme === 'dark'
                    ? 'fas fa-moon text-sky-400 text-lg w-5 text-center'
                    : 'fas fa-sun text-amber-500 text-lg w-5 text-center';
            }
        }

        // ==================== MENU ACCORDION ====================
        function toggleMenuAccordion(panelId, chevId) {
            const panel = document.getElementById(panelId);
            const chev = document.getElementById(chevId);
            if (!panel) return;
            panel.classList.toggle('hidden');
            if (chev) chev.classList.toggle('rotate-180');
        }

        function navigateTo(screenName) {
            if (screenName !== 'minigame') {
                stopCrashEngine();
                stopPlinkoTimers();
                stopAofAuto();
            }
            const loader = document.getElementById('page-loader');
            loader.classList.remove('loader-hidden');
            setTimeout(() => {
                showScreenDirect(screenName);
                window.scrollTo({ top: 0, behavior: 'smooth' });
                setTimeout(() => loader.classList.add('loader-hidden'), 200);
            }, 220);
        }

        function showScreenDirect(screen) {
            ['register', 'login', 'app', 'menu', 'withdraw', 'profile', 'security', 'aviator', 'minigame'].forEach(s => {
                const el = document.getElementById('screen-' + s);
                if (el) el.classList.add('hidden');
            });
            const targetEl = document.getElementById('screen-' + screen);
            if (targetEl) targetEl.classList.remove('hidden');

            const isFullScreenGame = screen === 'aviator' || screen === 'minigame';
            document.getElementById('main-header').classList.toggle('hidden', isFullScreenGame);
            document.getElementById('main-bottom-nav').classList.toggle('hidden', isFullScreenGame);
            document.getElementById('xbet-bottom-footer').classList.toggle('hidden', isFullScreenGame);
        }

        function updateBalancesUI() {
            const balNum = currentUser ? parseFloat(currentUser.balance.toString().replace(/,/g, '')) : 0;
            const formatted = balNum.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
            if (document.getElementById('user-balance')) document.getElementById('user-balance').innerText = formatted;
            if (document.getElementById('menu-balance')) document.getElementById('menu-balance').innerText = formatted + ' LKR';
            if (document.getElementById('withdraw-top-bal')) document.getElementById('withdraw-top-bal').innerText = formatted + ' LKR';
            if (document.getElementById('aviator-top-bal')) document.getElementById('aviator-top-bal').innerText = formatted + ' LKR';
            if (document.getElementById('minigame-bal-pill')) document.getElementById('minigame-bal-pill').innerText = formatted + ' LKR';
            if (document.getElementById('plinko-board-balance')) document.getElementById('plinko-board-balance').innerText = formatted + ' LKR';
            if (document.getElementById('aof-balance-label')) document.getElementById('aof-balance-label').innerText = formatted + ' LKR';
            if (document.getElementById('u7-balance-label')) document.getElementById('u7-balance-label').innerText = formatted + ' LKR';
            if (document.getElementById('aviator-menu-userid') && currentUser) {
                document.getElementById('aviator-menu-userid').innerText = currentUser.id;
            }
            if (document.getElementById('deposit-modal-userid')) {
                document.getElementById('deposit-modal-userid').innerText = currentUser ? currentUser.id : 'Guest';
            }
            updateMenuIdentityUI();
            renderSecurityUI();
        }

        function setRegTab(tab) {
            currentRegTab = tab; window.currentRegTab = tab;
            ['oneclick', 'phone', 'email', 'socials'].forEach(t => {
                const button = document.getElementById('reg-tab-' + t);
                if (button) button.classList.toggle('tab-active', t === tab);
            });
            document.getElementById('reg-phone-box')?.classList.toggle('hidden', tab !== 'phone');
            document.getElementById('reg-email-box')?.classList.toggle('hidden', tab !== 'email');
            document.getElementById('reg-socials-box')?.classList.toggle('hidden', tab !== 'socials');
            const submit = document.querySelector('#register-form button[type="submit"]');
            if (submit) submit.classList.toggle('hidden', tab === 'socials' || tab === 'phone');
            const message = document.getElementById('reg-auth-message');
            if (message) message.classList.add('hidden');
        }

        let captchaSuccessAction = null;
        // Each challenge places the shooting target at a fresh, reachable point inside the goal.
        let captchaTarget = { x: 292, y: 184 };
        function setCaptchaTarget(x, y) {
            captchaTarget = { x, y };
            ['captcha-target-ring'].forEach(id => { const el=document.getElementById(id); if(el){el.setAttribute('cx',x);el.setAttribute('cy',y);} });
            document.querySelectorAll('#captcha-modal svg circle').forEach(el => {
                if (el.getAttribute('r') === '19' || (el.getAttribute('r') === '4' && el.getAttribute('fill') === '#fff')) { el.setAttribute('cx',x); el.setAttribute('cy',y); }
            });
            const flash=document.getElementById('captcha-goal-flash'); if(flash){flash.setAttribute('cx',x);flash.setAttribute('cy',y);}
            const label=document.getElementById('captcha-success-label'); if(label) label.setAttribute('transform',`translate(${x} ${Math.max(54,y-72)})`);
        }
        function openGoalCaptcha(action) {
            captchaSuccessAction = typeof action === 'function' ? action : null;
            // Keep the target away from the posts and vary both height and side on every new attempt.
            setCaptchaTarget(220 + Math.random() * 144, 151 + Math.random() * 59);
            const slider = document.getElementById('captcha-slider');
            const thumb = document.getElementById('slider-thumb');
            const feedback = document.getElementById('captcha-feedback');
            document.getElementById('captcha-keeper')?.classList.remove('keeper-goal-celebrate','keeper-goal-dive');
            document.getElementById('captcha-goal-flash')?.classList.remove('goal-flash');
            document.getElementById('captcha-net-ripple')?.classList.remove('net-hit');
            document.getElementById('captcha-crowd-flash')?.classList.remove('crowd-cheer');
            document.getElementById('captcha-success-label')?.classList.remove('show-success');
            document.getElementById('captcha-ball-trail')?.classList.remove('trail-active');
            document.getElementById('captcha-keeper')?.style.removeProperty('transform');
            document.getElementById('captcha-ball')?.classList.remove('ball-scored');
            if (slider) { slider.disabled = false; slider.value = 0; }
            if (thumb) thumb.style.left = '42px';
            moveBall(0);
            if (feedback) feedback.textContent = 'New target! Read the keeper, aim carefully, then release to shoot.';
            document.getElementById('captcha-modal')?.classList.remove('hidden');
        }
        function openCaptchaModal(e) {
            e.preventDefault();
            openGoalCaptcha(() => window.startRegistration?.());
        }
        function openLoginCaptcha(e) {
            e.preventDefault();
            openGoalCaptcha(() => window.handleLogin?.(e));
        }
        function closeCaptchaModal() {
            document.getElementById('captcha-modal')?.classList.add('hidden');
            captchaSuccessAction = null;
        }
        function getCaptchaBallPosition(val) {
            const value = Math.max(0, Math.min(100, Number(val) || 0));
            // The ball follows a shallow airborne arc from the foreground into
            // the centre of the goal. The exact centre is reached at slider 52.
            const t = value / 52;
            const start = { x: 430, y: 237 };
            const control = { x: 355, y: 112 };
            const target = captchaTarget;
            if (t <= 1) {
                const u = 1 - t;
                return {
                    x: u*u*start.x + 2*u*t*control.x + t*t*target.x,
                    y: u*u*start.y + 2*u*t*control.y + t*t*target.y,
                    scale: 1 - 0.22*t,
                    rotation: 360*t
                };
            }
            // Continue beyond the target so the player can overshoot and correct.
            const extra = Math.min(1, t - 1);
            return {
                x: target.x - 126*extra,
                y: target.y - 144*extra,
                scale: Math.max(0.62, 0.78 - 0.12*extra),
                rotation: 360 + 220*extra
            };
        }
        function moveBall(val) {
            const thumb = document.getElementById('slider-thumb');
            const ball = document.getElementById('captcha-ball');
            const value = Math.max(0, Math.min(100, Number(val) || 0));
            if (thumb) {
                const track = thumb.parentElement;
                const half = thumb.offsetWidth / 2;
                const travel = Math.max(0, track.clientWidth - thumb.offsetWidth);
                thumb.style.left = (half + travel * value / 100) + 'px';
            }
            const pos = getCaptchaBallPosition(value);
            if (ball) ball.setAttribute('transform', `translate(${pos.x.toFixed(2)} ${pos.y.toFixed(2)}) rotate(${pos.rotation.toFixed(1)}) scale(${pos.scale.toFixed(3)}) translate(-430 -237)`);
            const keeper = document.getElementById('captcha-keeper');
            if (keeper && !keeper.classList.contains('keeper-goal-dive') && !keeper.classList.contains('keeper-goal-celebrate')) {
                // Goalkeeper subtly reads the shot and shifts toward the ball before diving.
                const anticipation = Math.max(0, Math.min(1, value / 52));
                const lean = anticipation * 10;
                keeper.style.transform = `translate(${lean.toFixed(1)}px,${(-anticipation*2.5).toFixed(1)}px) rotate(${(anticipation*3.5).toFixed(1)}deg)`;
            }
            const trail = document.getElementById('captcha-ball-trail');
            if (trail) {
                trail.setAttribute('d', `M430 237 Q${(392-(value*0.72)).toFixed(1)} ${(112+(value*0.12)).toFixed(1)} ${pos.x.toFixed(1)} ${pos.y.toFixed(1)}`);
                trail.classList.toggle('trail-active', value > 4 && value < 51);
            }
        }
        function checkGoal(val) {
            const slider = document.getElementById('captcha-slider');
            const feedback = document.getElementById('captcha-feedback');
            if (!slider || !captchaSuccessAction || slider.disabled) return;

            const value = Math.max(0, Math.min(100, Number(val) || 0));
            const pos = getCaptchaBallPosition(value);
            const distance = Math.hypot(pos.x - captchaTarget.x, pos.y - captchaTarget.y);

            // The target ring is 42 SVG units wide. Allow the ball to enter
            // its visible inner area instead of requiring a tiny exact value.
            // Snap the ball to the target centre after a successful drop.
            if (distance <= 31) {
                slider.value = '52';
                moveBall(52);
                if (feedback) feedback.textContent = 'GOAL! Great shot — verification complete.';
                const keeper = document.getElementById('captcha-keeper');
                const flash = document.getElementById('captcha-goal-flash');
                const ball = document.getElementById('captcha-ball');
                const netRipple = document.getElementById('captcha-net-ripple');
                const crowdFlash = document.getElementById('captcha-crowd-flash');
                const successLabel = document.getElementById('captcha-success-label');
                if (keeper) keeper.style.removeProperty('transform');
                const action = captchaSuccessAction;
                captchaSuccessAction = null;
                slider.disabled = true;

                // The ball travels into the back of the net, then the keeper
                // reacts to the missed save and celebrates the goal.
                if (ball) {
                    ball.classList.add('ball-scored');
                    const start = performance.now();
                    const duration = 380;
                    const animateShot = now => {
                        const t = Math.min(1, (now - start) / duration);
                        const eased = 1 - Math.pow(1 - t, 3);
                        const x = captchaTarget.x + 5 * eased;
                        const y = captchaTarget.y - 40 * eased;
                        const scale = .78 - .27 * eased;
                        const rotation = 360 + 420 * eased;
                        ball.setAttribute('transform', `translate(${x.toFixed(2)} ${y.toFixed(2)}) rotate(${rotation.toFixed(1)}) scale(${scale.toFixed(3)}) translate(-430 -237)`);
                        if (t < 1) requestAnimationFrame(animateShot);
                    };
                    requestAnimationFrame(animateShot);
                }
                if (flash) { flash.classList.remove('goal-flash'); void flash.getBoundingClientRect(); flash.classList.add('goal-flash'); }
                if (netRipple) { netRipple.classList.remove('net-hit'); void netRipple.getBoundingClientRect(); netRipple.classList.add('net-hit'); }
                if (crowdFlash) { crowdFlash.classList.remove('crowd-cheer'); void crowdFlash.getBoundingClientRect(); crowdFlash.classList.add('crowd-cheer'); }
                if (successLabel) { successLabel.classList.remove('show-success'); void successLabel.getBoundingClientRect(); successLabel.classList.add('show-success'); }
                if (keeper) {
                    keeper.classList.remove('keeper-goal-celebrate','keeper-goal-dive');
                    void keeper.getBoundingClientRect();
                    keeper.classList.add('keeper-goal-dive');
                    setTimeout(() => {
                        keeper.classList.remove('keeper-goal-dive');
                        void keeper.getBoundingClientRect();
                        keeper.classList.add('keeper-goal-celebrate');
                    }, 720);
                }
                setTimeout(() => {
                    document.getElementById('captcha-modal')?.classList.add('hidden');
                    slider.disabled = false;
                    if (action) action();
                }, 1450);
                return;
            }

            if (feedback) {
                feedback.textContent = distance > 42
                    ? (pos.x > 305 ? 'Keep going — guide the ball into the target.' : 'You went past the target — slide back slightly.')
                    : 'So close! Make a tiny adjustment toward the glowing centre.';
            }
        }
        function runLoginCaptcha(action) {
            openGoalCaptcha(action);
        }

        function completeRegistration() {
            // Registration is handled by Firebase Authentication in the module script.
            if (window.startRegistration) window.startRegistration();
        }

        function enterAppFromModal() {
            document.getElementById('success-modal').classList.add('hidden');
            enterApp(currentUser, true);
        }

        function setLoginTab(tab) {
            window.currentLoginTab = tab;
            ['oneclick', 'phone', 'email', 'socials'].forEach(t => {
                const button = document.getElementById('login-tab-' + t);
                if (button) button.classList.toggle('tab-active', t === tab);
            });
            document.getElementById('login-oneclick-box')?.classList.toggle('hidden', tab !== 'oneclick');
            document.getElementById('login-phone-box')?.classList.toggle('hidden', tab !== 'phone');
            document.getElementById('login-email-form')?.classList.toggle('hidden', tab !== 'email');
            document.getElementById('login-socials-box')?.classList.toggle('hidden', tab !== 'socials');
            clearLoginError();
            const message = document.getElementById('login-auth-message');
            if (message) message.classList.add('hidden');
        }

        function clearLoginError() {
            const box = document.getElementById('login-error-box');
            if (box) box.classList.add('hidden');
        }

        function showLoginError(msg) {
            const box = document.getElementById('login-error-box');
            const text = document.getElementById('login-error-text');
            if (text) text.innerText = msg;
            if (box) box.classList.remove('hidden');
        }

        function togglePassword() {
            const inp = document.getElementById('login-pass');
            const eye = document.getElementById('pass-eye');
            if (inp.type === 'password') {
                inp.type = 'text';
                eye.classList.replace('fa-eye-slash', 'fa-eye');
            } else {
                inp.type = 'password';
                eye.classList.replace('fa-eye', 'fa-eye-slash');
            }
        }

        // Authentication is handled by the Firebase module (window.handleLogin).

        function enterApp(user, useTransition = true) {
            currentUser = user;
            if (typeof currentUser.balance !== 'number') {
                currentUser.balance = parseFloat(currentUser.balance) || DEFAULT_STARTING_BALANCE;
            }
            localStorage.setItem('smbet_gw_user', JSON.stringify(currentUser));
            document.getElementById('header-auth-btns').classList.add('hidden');
            document.getElementById('header-user-info').classList.remove('hidden');
            updateBalancesUI();
            renderWithdrawalRequestsUI();
            if (useTransition) navigateTo('app');
            else showScreenDirect('app');
        }

        function logout() {
            if (window.logoutFirebase) window.logoutFirebase().catch(console.error);
            currentUser = null;
            stopAviatorLoops();
            stopCrashEngine();
            stopPlinkoTimers();
            stopAofAuto();
            document.getElementById('header-auth-btns').classList.remove('hidden');
            document.getElementById('header-user-info').classList.add('hidden');
            navigateTo('register');
        }

        function openDepositNoticeModal() {
            updateBalancesUI();
            document.getElementById('deposit-notice-modal').classList.remove('hidden');
        }

        function closeDepositNoticeModal() {
            document.getElementById('deposit-notice-modal').classList.add('hidden');
        }

        function triggerDepositAgentContact() {
            closeDepositNoticeModal();
            showNotFoundCard('Deposit Agent Desk');
        }

        function navClick(type) {
            if (type === 'deposit') {
                openDepositNoticeModal();
                return;
            }
            if (type === 'betslip') {
                showNotFoundCard('Bet slip');
                return;
            }
        }

        function placeSportsBet(selection, odds) {
            if (!currentUser) {
                navigateTo('register');
                return;
            }
            const stake = 100;
            if (currentUser.balance < stake) {
                openDepositNoticeModal();
                return;
            }
            currentUser.balance = parseFloat((currentUser.balance - stake).toFixed(2));
            saveCurrentUserBalance();
            showNotFoundCard(`Sports Bet (${selection} @ ${odds})`);
        }

        // ==================== FULL SCREEN MINI-GAME ENGINE ====================
        function openMiniGame(gameName) {
            if (gameName === 'Bank Run') gameName = 'Bano Run';
            if (gameName === 'Pinko') gameName = 'Plinko';
            if (gameName === 'Car Resing') gameName = 'Car Racing';
            if (!currentUser) {
                navigateTo('register');
                return;
            }
            activeMiniGame = gameName;
            miniGameBusy = false;
            stopCrashEngine();
            stopPlinkoTimers();
            stopAofAuto();

            document.getElementById('minigame-title').innerText = gameName === 'Plinko' ? 'Plinko' : (gameName === 'Apple' ? 'Apple Of Fortune' : gameName);
            document.getElementById('minigame-result-banner').innerText = 'Ready to play';
            updateBalancesUI();

            const arenas = ['Crash', 'Plinko', 'Car Racing', 'Bano Run', 'Apple', 'SMGames', 'Under Or Over 7', 'Sky Game'];
            arenas.forEach(name => {
                const el = document.getElementById('game-arena-' + name);
                if (el) el.classList.add('hidden');
            });

            const activeArena = document.getElementById('game-arena-' + gameName);
            if (activeArena) activeArena.classList.remove('hidden');

            const isCrash = gameName === 'Crash';
            const isPlinko = gameName === 'Plinko';
            const isApple = gameName === 'Apple';
            const isUnderOver7 = gameName === 'Under Or Over 7';

            document.getElementById('minigame-generic-controls').classList.toggle('hidden', isCrash || isPlinko || isApple || isUnderOver7);

            navigateTo('minigame');

            if (isCrash) {
                startCrashEngine();
            } else if (isPlinko) {
                initPlinkoBoard();
                runPlinkoSplashSequence();
            } else if (isApple) {
                initAppleOfFortuneBoard();
            } else if (isUnderOver7) {
                initUnderOver7Game();
            }
        }

        function exitMiniGameToHome() {
            stopCrashEngine();
            stopPlinkoTimers();
            stopAofAuto();
            miniGameBusy = false;
            navigateTo('app');
        }

        function setMiniStake(val) {
            document.getElementById('minigame-stake').value = val;
        }

        function selectCarLane(laneIdx) {
            selectedCarLane = laneIdx;
            [0, 1, 2].forEach(i => {
                const lane = document.getElementById('car-lane-' + i);
                const btn = document.getElementById('car-lane-btn-' + i);
                if (lane) {
                    lane.classList.toggle('border-amber-400', i === laneIdx);
                    lane.classList.toggle('border-2', i === laneIdx);
                }
                if (btn) {
                    btn.className = i === laneIdx
                        ? 'py-3 rounded-xl bg-[#144374] border border-sky-400 text-white'
                        : 'py-3 rounded-xl bg-[#1d273b] border border-white/15';
                }
            });
        }

        function playMiniGameRound() {
            if (!currentUser) {
                navigateTo('register');
                return;
            }
            if (miniGameBusy) return;

            const stake = parseFloat(document.getElementById('minigame-stake').value);
            if (isNaN(stake) || stake < 20) {
                document.getElementById('minigame-result-banner').innerText = 'Minimum stake is 20 LKR';
                return;
            }
            if (currentUser.balance < stake) {
                openDepositNoticeModal();
                return;
            }

            miniGameBusy = true;
            currentUser.balance = parseFloat((currentUser.balance - stake).toFixed(2));
            saveCurrentUserBalance();

            const banner = document.getElementById('minigame-result-banner');
            const playBtn = document.getElementById('minigame-play-btn');
            playBtn.disabled = true;
            playBtn.classList.add('opacity-60');
            banner.innerText = `Running ${activeMiniGame}...`;

            if (activeMiniGame === 'Car Racing') {
                [0, 1, 2].forEach(i => { document.getElementById('car-hazard-' + i).innerText = ''; });
                document.getElementById('car-status-line').innerText = `Racing in Lane ${selectedCarLane + 1}...`;
                let ticks = 0;
                const iv = setInterval(() => {
                    ticks++;
                    const liveM = (1 + ticks * 0.25).toFixed(2);
                    document.getElementById('car-mult-badge').innerText = liveM + 'x';
                    if (ticks >= 6) {
                        clearInterval(iv);
                        const hazardLane = Math.floor(Math.random() * 3);
                        [0, 1, 2].forEach(i => {
                            document.getElementById('car-hazard-' + i).innerText = i === hazardLane ? '🚧' : '✅';
                        });
                        if (hazardLane !== selectedCarLane) {
                            const mult = parseFloat((1.4 + Math.random() * 1.4).toFixed(2));
                            const win = parseFloat((stake * mult).toFixed(2));
                            currentUser.balance = parseFloat((currentUser.balance + win).toFixed(2));
                            saveCurrentUserBalance();
                            document.getElementById('car-mult-badge').innerText = mult.toFixed(2) + 'x';
                            document.getElementById('car-status-line').innerText = `Clear lane! Won ${win.toFixed(2)} LKR (${mult.toFixed(2)}x)`;
                            banner.innerText = `Won ${win.toFixed(2)} LKR!`;
                        } else {
                            document.getElementById('car-status-line').innerText = `Roadblock in Lane ${selectedCarLane + 1}!`;
                            banner.innerText = `Lost ${stake.toFixed(2)} LKR`;
                        }
                        finishGenericRound(playBtn);
                    }
                }, 180);
            } else if (activeMiniGame === 'Bano Run') {
                let dist = 0;
                const iv = setInterval(() => {
                    dist += 35;
                    const mult = (1 + dist * 0.012).toFixed(2);
                    document.getElementById('bano-dist-badge').innerText = `${dist}m • ${mult}x`;
                    document.getElementById('bano-progress-bar').style.width = Math.min(100, dist / 2) + '%';
                    if (dist >= 175) {
                        clearInterval(iv);
                        const won = Math.random() < 0.55;
                        if (won) {
                            const finalM = parseFloat((1.5 + Math.random() * 1.6).toFixed(2));
                            const win = parseFloat((stake * finalM).toFixed(2));
                            currentUser.balance = parseFloat((currentUser.balance + win).toFixed(2));
                            saveCurrentUserBalance();
                            document.getElementById('bano-status-line').innerText = `Finished dash! Won ${win.toFixed(2)} LKR (${finalM.toFixed(2)}x)`;
                            banner.innerText = `Won ${win.toFixed(2)} LKR!`;
                        } else {
                            document.getElementById('bano-status-line').innerText = 'Tripped on obstacle before finish!';
                            banner.innerText = `Lost ${stake.toFixed(2)} LKR`;
                        }
                        finishGenericRound(playBtn);
                    }
                }, 180);
            } else if (activeMiniGame === 'SMGames') {
                const syms = ['★', '◆', '♥', '7', '♠'];
                let spins = 0;
                const iv = setInterval(() => {
                    spins++;
                    [0, 1, 2].forEach(i => {
                        document.getElementById('sm-reel-' + i).innerText = syms[Math.floor(Math.random() * syms.length)];
                    });
                    if (spins >= 8) {
                        clearInterval(iv);
                        const r0 = syms[Math.floor(Math.random() * syms.length)];
                        const r1 = Math.random() < 0.45 ? r0 : syms[Math.floor(Math.random() * syms.length)];
                        const r2 = Math.random() < 0.25 ? r0 : syms[Math.floor(Math.random() * syms.length)];
                        document.getElementById('sm-reel-0').innerText = r0;
                        document.getElementById('sm-reel-1').innerText = r1;
                        document.getElementById('sm-reel-2').innerText = r2;
                        let mult = 0;
                        if (r0 === r1 && r1 === r2) mult = 4.0;
                        else if (r0 === r1 || r1 === r2 || r0 === r2) mult = 1.6;
                        if (mult > 0) {
                            const win = parseFloat((stake * mult).toFixed(2));
                            currentUser.balance = parseFloat((currentUser.balance + win).toFixed(2));
                            saveCurrentUserBalance();
                            document.getElementById('smgames-mult-badge').innerText = mult.toFixed(2) + 'x';
                            document.getElementById('smgames-status-line').innerText = `Matched! Won ${win.toFixed(2)} LKR`;
                            banner.innerText = `Won ${win.toFixed(2)} LKR!`;
                        } else {
                            document.getElementById('smgames-mult-badge').innerText = '0.00x';
                            document.getElementById('smgames-status-line').innerText = 'No matching reel symbol';
                            banner.innerText = `Lost ${stake.toFixed(2)} LKR`;
                        }
                        finishGenericRound(playBtn);
                    }
                }, 110);
            } else if (activeMiniGame === 'Sky Game') {
                let m = 1.00;
                const target = parseFloat((1.2 + Math.random() * 2.5).toFixed(2));
                const iv = setInterval(() => {
                    m = parseFloat((m + 0.14).toFixed(2));
                    document.getElementById('sky-mult-badge').innerText = m.toFixed(2) + 'x';
                    document.getElementById('sky-altitude-label').innerText = m.toFixed(2) + 'x';
                    document.getElementById('sky-craft').style.transform = `translateY(-${Math.min(28, Math.round((m - 1) * 14))}px)`;
                    if (m >= target) {
                        clearInterval(iv);
                        const won = Math.random() < 0.55;
                        if (won) {
                            const win = parseFloat((stake * m).toFixed(2));
                            currentUser.balance = parseFloat((currentUser.balance + win).toFixed(2));
                            saveCurrentUserBalance();
                            document.getElementById('sky-status-line').innerText = `Cloud boost at ${m.toFixed(2)}x! Won ${win.toFixed(2)} LKR`;
                            banner.innerText = `Won ${win.toFixed(2)} LKR!`;
                        } else {
                            document.getElementById('sky-craft').style.transform = 'translateY(0px)';
                            document.getElementById('sky-status-line').innerText = `Turbulence at ${m.toFixed(2)}x!`;
                            banner.innerText = `Lost ${stake.toFixed(2)} LKR`;
                        }
                        finishGenericRound(playBtn);
                    }
                }, 150);
            }
        }

        function finishGenericRound(playBtn) {
            playBtn.disabled = false;
            playBtn.classList.remove('opacity-60');
            miniGameBusy = false;
        }

        // ==================== UNDER OR OVER 7 ENGINE ====================
        function renderDieFace(dieWrapperId, value) {
            const wrap = document.getElementById(dieWrapperId);
            if (!wrap) return;
            const faceGrid = wrap.querySelector('div');
            if (!faceGrid) return;

            const pipPositions = {
                1: [4],
                2: [2, 6],
                3: [2, 4, 6],
                4: [0, 2, 6, 8],
                5: [0, 2, 4, 6, 8],
                6: [0, 3, 6, 2, 5, 8]
            };
            const activePips = pipPositions[value] || [4];
            let html = '';
            for (let i = 0; i < 9; i++) {
                const hasPip = activePips.includes(i);
                const isRed = value === 1 && i === 4;
                html += `<span class="w-3 h-3 rounded-full ${hasPip ? (isRed ? 'bg-rose-600 shadow-sm' : 'bg-slate-900 shadow-sm') : 'bg-transparent'}"></span>`;
            }
            faceGrid.innerHTML = html;
        }

        function initUnderOver7Game() {
            u7Rolling = false;
            updateU7ChoiceUI();
            updateU7StakeUI();
            renderDieFace('u7-die-1', u7Die1);
            renderDieFace('u7-die-2', u7Die2);
            document.getElementById('u7-header-status').innerText = 'Select your odds';
            document.getElementById('u7-roll-sum-badge').innerText = `Sum: ${u7Die1 + u7Die2}`;
            document.getElementById('u7-result-text').innerText = 'Pick Over 7, Equal 7 or Under 7';
            updateBalancesUI();
        }

        function selectU7Choice(choice) {
            u7Choice = choice;
            updateU7ChoiceUI();
            const labelMap = {
                over: 'Over 7 (x 2.3)',
                equal: 'Equal 7 (x 5.8)',
                under: 'Under 7 (x 2.3)'
            };
            document.getElementById('u7-header-status').innerText = `Selected: ${labelMap[choice]}`;
        }

        function updateU7ChoiceUI() {
            ['over', 'equal', 'under'].forEach(k => {
                const card = document.getElementById('u7-choice-' + k);
                const radio = document.getElementById('u7-radio-' + k);
                const selected = u7Choice === k;
                if (card) {
                    card.className = selected
                        ? 'bg-[#363d52] border-2 border-amber-400 rounded-xl p-2 flex flex-col items-center justify-center shadow-lg transition'
                        : 'bg-[#2a2f3d] hover:bg-[#323849] border-2 border-white/15 rounded-xl p-2 flex flex-col items-center justify-center transition';
                }
                if (radio) {
                    radio.innerHTML = selected ? '<span class="w-2 h-2 rounded-full bg-amber-400 block"></span>' : '';
                }
            });
        }

        function updateU7StakeUI() {
            const lbl = document.getElementById('u7-stake-label');
            if (lbl) lbl.innerText = `${u7Stake.toLocaleString('en-US')} LKR`;
        }

        function applyU7Modifier(mod) {
            const bal = currentUser ? Math.max(20, Math.floor(parseFloat(currentUser.balance))) : 10000;
            if (mod === 'MIN') u7Stake = 20;
            else if (mod === 'X2') u7Stake = Math.min(bal, Math.max(20, u7Stake * 2));
            else if (mod === 'X/2') u7Stake = Math.max(20, Math.floor(u7Stake / 2));
            else if (mod === 'MAX') u7Stake = Math.max(20, bal);
            updateU7StakeUI();
        }

        function cycleU7PresetStake() {
            u7PresetIndex = (u7PresetIndex + 1) % U7_PRESET_STAKES.length;
            u7Stake = U7_PRESET_STAKES[u7PresetIndex];
            updateU7StakeUI();
        }

        function resetUnderOver7Round() {
            if (u7Rolling) return;
            u7Choice = null;
            u7Die1 = 4;
            u7Die2 = 1;
            updateU7ChoiceUI();
            renderDieFace('u7-die-1', u7Die1);
            renderDieFace('u7-die-2', u7Die2);
            document.getElementById('u7-header-status').innerText = 'Select your odds';
            document.getElementById('u7-roll-sum-badge').innerText = `Sum: ${u7Die1 + u7Die2}`;
            document.getElementById('u7-result-text').innerText = 'Round reset — pick your odds';
        }

        function playUnderOver7Round() {
            if (!currentUser) {
                navigateTo('register');
                return;
            }
            if (u7Rolling) return;
            if (!u7Choice) {
                u7Choice = 'over';
                updateU7ChoiceUI();
            }
            if (u7Stake < 20 || parseFloat(currentUser.balance) < u7Stake) {
                openDepositNoticeModal();
                return;
            }

            u7Rolling = true;
            currentUser.balance = parseFloat((parseFloat(currentUser.balance) - u7Stake).toFixed(2));
            saveCurrentUserBalance();

            const d1El = document.getElementById('u7-die-1');
            const d2El = document.getElementById('u7-die-2');
            d1El.classList.add('dice-rolling');
            d2El.classList.add('dice-rolling');
            document.getElementById('u7-header-status').innerText = 'Rolling dice...';

            let ticks = 0;
            const iv = setInterval(() => {
                ticks++;
                const r1 = Math.floor(Math.random() * 6) + 1;
                const r2 = Math.floor(Math.random() * 6) + 1;
                renderDieFace('u7-die-1', r1);
                renderDieFace('u7-die-2', r2);
                document.getElementById('u7-roll-sum-badge').innerText = `Sum: ${r1 + r2}`;

                if (ticks >= 10) {
                    clearInterval(iv);
                    d1El.classList.remove('dice-rolling');
                    d2El.classList.remove('dice-rolling');

                    u7Die1 = Math.floor(Math.random() * 6) + 1;
                    u7Die2 = Math.floor(Math.random() * 6) + 1;
                    renderDieFace('u7-die-1', u7Die1);
                    renderDieFace('u7-die-2', u7Die2);

                    const sum = u7Die1 + u7Die2;
                    document.getElementById('u7-roll-sum-badge').innerText = `Sum: ${sum}`;

                    const won =
                        (u7Choice === 'over' && sum > 7) ||
                        (u7Choice === 'equal' && sum === 7) ||
                        (u7Choice === 'under' && sum < 7);

                    if (won) {
                        const mult = U7_ODDS[u7Choice];
                        const payout = parseFloat((u7Stake * mult).toFixed(2));
                        currentUser.balance = parseFloat((parseFloat(currentUser.balance) + payout).toFixed(2));
                        saveCurrentUserBalance();

                        document.getElementById('u7-header-status').innerText = `WON ${payout.toFixed(2)} LKR! (Sum ${sum})`;
                        document.getElementById('u7-result-text').innerText = `Dice ${u7Die1}+${u7Die2}=${sum} • Won ${payout.toFixed(2)} LKR`;
                    } else {
                        document.getElementById('u7-header-status').innerText = `Dice Sum: ${sum} — Try Again`;
                        document.getElementById('u7-result-text').innerText = `Dice ${u7Die1}+${u7Die2}=${sum} • No win`;
                    }
                    u7Rolling = false;
                }
            }, 90);
        }

        // ==================== APPLE OF FORTUNE (8x5 WOOD BOARD) ENGINE ====================
        function initAppleOfFortuneBoard() {
            aofActive = false;
            aofCurrentRow = 0;
            aofRowBoards = [];
            aofPickedCols = [];
            document.getElementById('aof-stake-popover').classList.add('hidden');
            document.getElementById('aof-top-banner-text').innerText = 'Please place your bet';
            document.getElementById('aof-stake-label').innerText = `${aofStake} LKR`;
            document.getElementById('aof-round-status-badge').innerText = 'Row 1 / 8';
            setAofMainButtonTakeMode(false);
            updateBalancesUI();
            renderAppleOfFortuneGrid(false);
        }

        function toggleAofSound() {
            aofSoundOn = !aofSoundOn;
            const icon = document.getElementById('aof-sound-icon');
            if (icon) {
                icon.className = aofSoundOn ? 'fas fa-volume-up' : 'fas fa-volume-mute';
            }
        }

        function toggleAofStakePopover() {
            if (aofActive) return;
            document.getElementById('aof-stake-popover').classList.toggle('hidden');
        }

        function selectAofStake(val) {
            if (aofActive) return;
            aofStake = val;
            document.getElementById('aof-stake-label').innerText = `${aofStake} LKR`;
            document.getElementById('aof-stake-popover').classList.add('hidden');
        }

        function toggleAofAutoMode() {
            aofAutoEnabled = !aofAutoEnabled;
            const btn = document.getElementById('aof-auto-btn');
            if (btn) {
                btn.classList.toggle('ring-2', aofAutoEnabled);
                btn.classList.toggle('ring-yellow-300', aofAutoEnabled);
                btn.innerText = aofAutoEnabled ? 'AUTO: ON' : 'AUTO';
            }
            if (!aofAutoEnabled) {
                stopAofAuto();
            } else if (aofActive) {
                scheduleNextAofAutoStep();
            }
        }

        function stopAofAuto() {
            clearTimeout(aofAutoTimer);
            aofAutoTimer = null;
        }

        function scheduleNextAofAutoStep() {
            stopAofAuto();
            if (!aofAutoEnabled || !aofActive) return;
            aofAutoTimer = setTimeout(() => {
                if (!aofActive || !aofAutoEnabled) return;
                const randomCol = Math.floor(Math.random() * AOF_COLS);
                handleAofTileClick(aofCurrentRow, randomCol);
            }, 650);
        }

        function setAofMainButtonTakeMode(canTake) {
            const btn = document.getElementById('aof-main-play-btn');
            const icon = document.getElementById('aof-main-play-icon');
            const label = document.getElementById('aof-main-play-label');
            if (!btn || !icon || !label) return;

            if (canTake) {
                btn.className = 'w-20 h-20 rounded-full bg-gradient-to-b from-amber-400 via-amber-500 to-amber-700 border-4 border-yellow-200 flex flex-col items-center justify-center text-slate-950 shadow-xl shrink-0 transition active:scale-95';
                icon.className = 'fas fa-hand-holding-usd text-xl drop-shadow';
                label.classList.remove('hidden');
            } else {
                btn.className = 'w-20 h-20 rounded-full aof-green-play-btn flex flex-col items-center justify-center text-white shrink-0 transition';
                icon.className = 'fas fa-play text-2xl ml-1 drop-shadow';
                label.classList.add('hidden');
            }
        }

        function handleAofMainButton() {
            if (!currentUser) {
                navigateTo('register');
                return;
            }
            if (aofActive) {
                takeAppleOfFortuneWinnings();
            } else {
                startAppleOfFortuneRound();
            }
        }

        function startAppleOfFortuneRound() {
            if (!currentUser) return;
            if (aofStake < 20 || parseFloat(currentUser.balance) < aofStake) {
                openDepositNoticeModal();
                return;
            }

            currentUser.balance = parseFloat((parseFloat(currentUser.balance) - aofStake).toFixed(2));
            saveCurrentUserBalance();

            aofActive = true;
            aofCurrentRow = 0;
            aofPickedCols = [];
            aofRowBoards = [];

            for (let r = 0; r < AOF_ROW_MULTS.length; r++) {
                const applesCount = r < 4 ? 3 : 2;
                const indices = [0, 1, 2, 3, 4];
                for (let i = indices.length - 1; i > 0; i--) {
                    const j = Math.floor(Math.random() * (i + 1));
                    [indices[i], indices[j]] = [indices[j], indices[i]];
                }
                const appleSet = new Set(indices.slice(0, applesCount));
                const rowArr = [];
                for (let c = 0; c < AOF_COLS; c++) {
                    rowArr.push(appleSet.has(c) ? 'apple' : 'core');
                }
                aofRowBoards.push(rowArr);
            }

            document.getElementById('aof-stake-popover').classList.add('hidden');
            document.getElementById('aof-top-banner-text').innerText = `Pick an Apple • Row 1 (x${AOF_ROW_MULTS[0].toFixed(2)})`;
            document.getElementById('aof-round-status-badge').innerText = 'Row 1 / 8';
            setAofMainButtonTakeMode(false);
            renderAppleOfFortuneGrid(false);

            if (aofAutoEnabled) {
                scheduleNextAofAutoStep();
            }
        }

        function handleAofTileClick(rowIdx, colIdx) {
            if (!aofActive || rowIdx !== aofCurrentRow) return;
            stopAofAuto();

            const outcome = aofRowBoards[rowIdx][colIdx];
            aofPickedCols[rowIdx] = colIdx;

            if (outcome === 'apple') {
                const mult = AOF_ROW_MULTS[rowIdx];
                const potentialWin = parseFloat((aofStake * mult).toFixed(2));

                if (rowIdx === AOF_ROW_MULTS.length - 1) {
                    aofActive = false;
                    currentUser.balance = parseFloat((parseFloat(currentUser.balance) + potentialWin).toFixed(2));
                    saveCurrentUserBalance();
                    setAofMainButtonTakeMode(false);
                    document.getElementById('aof-top-banner-text').innerText = `TOP x${mult.toFixed(2)}! Won ${potentialWin.toFixed(2)} LKR`;
                    document.getElementById('aof-round-status-badge').innerText = 'Completed 8 / 8';
                    renderAppleOfFortuneGrid(true);
                } else {
                    aofCurrentRow = rowIdx + 1;
                    const nextMult = AOF_ROW_MULTS[aofCurrentRow];
                    document.getElementById('aof-top-banner-text').innerText = `Win ${potentialWin.toFixed(2)} LKR (x${mult.toFixed(2)}) • Next x${nextMult.toFixed(2)}`;
                    document.getElementById('aof-round-status-badge').innerText = `Row ${aofCurrentRow + 1} / 8`;
                    setAofMainButtonTakeMode(true);
                    renderAppleOfFortuneGrid(false);
                    if (aofAutoEnabled) {
                        scheduleNextAofAutoStep();
                    }
                }
            } else {
                aofActive = false;
                setAofMainButtonTakeMode(false);
                document.getElementById('aof-top-banner-text').innerText = `Rotten core! Lost ${aofStake.toFixed(2)} LKR`;
                document.getElementById('aof-round-status-badge').innerText = `Row ${rowIdx + 1} / 8`;
                renderAppleOfFortuneGrid(true);
            }
        }

        function takeAppleOfFortuneWinnings() {
            if (!aofActive || aofCurrentRow === 0 || !currentUser) return;
            stopAofAuto();
            const achievedRow = aofCurrentRow - 1;
            const mult = AOF_ROW_MULTS[achievedRow];
            const payout = parseFloat((aofStake * mult).toFixed(2));

            currentUser.balance = parseFloat((parseFloat(currentUser.balance) + payout).toFixed(2));
            saveCurrentUserBalance();

            aofActive = false;
            setAofMainButtonTakeMode(false);
            document.getElementById('aof-top-banner-text').innerText = `TAKEN: ${payout.toFixed(2)} LKR (x${mult.toFixed(2)})`;
            renderAppleOfFortuneGrid(true);
        }

        function renderAppleOfFortuneGrid(revealAll = false) {
            const container = document.getElementById('aof-grid-rows');
            if (!container) return;

            let html = '';
            for (let r = AOF_ROW_MULTS.length - 1; r >= 0; r--) {
                const multVal = AOF_ROW_MULTS[r];
                const isCurrentActiveRow = aofActive && r === aofCurrentRow;
                const isCompletedRow = r < aofCurrentRow || (!aofActive && aofPickedCols[r] !== undefined);
                const multActiveClass = isCurrentActiveRow ? 'aof-stone-mult-active' : (isCompletedRow ? 'aof-stone-mult-active opacity-85' : 'aof-stone-mult text-amber-100');

                let tilesHtml = '';
                for (let c = 0; c < AOF_COLS; c++) {
                    const isPicked = aofPickedCols[r] === c;
                    const cellType = aofRowBoards[r] ? aofRowBoards[r][c] : null;
                    const showIcon = isPicked || (revealAll && cellType);

                    let content = '';
                    let tileExtraStyle = '';

                    if (showIcon && cellType === 'apple') {
                        content = `<span class="text-base sm:text-lg leading-none drop-shadow">🍎</span>`;
                        tileExtraStyle = isPicked ? 'ring-2 ring-emerald-300 bg-emerald-950/60' : 'opacity-90';
                    } else if (showIcon && cellType === 'core') {
                        content = `<span class="text-sm sm:text-base leading-none opacity-85">🍂</span>`;
                        tileExtraStyle = isPicked ? 'ring-2 ring-rose-400 bg-rose-950/70' : 'opacity-60';
                    }

                    const clickableClass = isCurrentActiveRow
                        ? 'cursor-pointer hover:brightness-110 active:scale-95 ring-1 ring-amber-200/50'
                        : 'cursor-default';

                    tilesHtml += `
                        <button type="button"
                            ${isCurrentActiveRow ? `onclick="handleAofTileClick(${r}, ${c})"` : ''}
                            class="h-8 sm:h-9 rounded-md aof-wood-tile ${tileExtraStyle} ${clickableClass} flex items-center justify-center transition">
                            ${content}
                        </button>
                    `;
                }

                html += `
                    <div class="grid grid-cols-12 gap-1 items-center">
                        <div class="col-span-10 grid grid-cols-5 gap-1">
                            ${tilesHtml}
                        </div>
                        <div class="col-span-2 h-8 sm:h-9 rounded-md ${multActiveClass} flex items-center justify-center text-[11px] sm:text-xs font-black tracking-tight px-1">
                            x${multVal.toFixed(2)}
                        </div>
                    </div>
                `;
            }

            container.innerHTML = html;
        }

        // ==================== PLINKO (BGAMING) ENGINE ====================
        function initPlinkoBoard() {
            plinkoLastWin = null;
            document.getElementById('plinko-last-win-pill').innerText = '';
            setPlinkoRisk(plinkoRisk);
            setPlinkoBetMode(plinkoBetMode);
            updatePlinkoBetDisplay();
            renderPlinkoLinesSelector();
            renderPlinkoPegsAndBuckets();
            updateBalancesUI();
        }

        function stopPlinkoTimers() {
            clearTimeout(plinkoSplashTimer);
            clearTimeout(plinkoAutoTimer);
            plinkoSplashTimer = null;
            plinkoAutoTimer = null;
        }

        function runPlinkoSplashSequence() {
            stopPlinkoTimers();
            const splash = document.getElementById('plinko-splash-screen');
            const board = document.getElementById('plinko-active-board');
            const bar = document.getElementById('plinko-splash-bar');

            splash.classList.remove('hidden');
            board.classList.add('hidden');
            bar.style.width = '20%';

            setTimeout(() => { bar.style.width = '65%'; }, 250);
            setTimeout(() => { bar.style.width = '100%'; }, 550);

            plinkoSplashTimer = setTimeout(() => {
                splash.classList.add('hidden');
                board.classList.remove('hidden');
                renderPlinkoPegsAndBuckets();
            }, 850);
        }

        function togglePlinkoSound() {
            plinkoSoundOn = !plinkoSoundOn;
            const icon = document.getElementById('plinko-sound-icon');
            if (icon) {
                icon.className = plinkoSoundOn ? 'fas fa-volume-up' : 'fas fa-volume-mute';
            }
        }

        function setPlinkoRisk(risk) {
            plinkoRisk = risk;
            ['High', 'Normal', 'Low'].forEach(r => {
                const btn = document.getElementById('plinko-risk-' + r);
                if (!btn) return;
                btn.className = r === risk
                    ? 'w-full px-2 py-1 rounded-md flex items-center space-x-1.5 bg-purple-950/80 text-white shadow-inner transition'
                    : 'w-full px-2 py-1 rounded-md flex items-center space-x-1.5 text-purple-200 hover:bg-white/10 transition';
            });
            renderPlinkoPegsAndBuckets();
        }

        function setPlinkoBetMode(mode) {
            plinkoBetMode = mode;
            ['Manual', 'Auto'].forEach(m => {
                const btn = document.getElementById('plinko-mode-' + m);
                if (!btn) return;
                btn.className = m === mode
                    ? 'w-full px-2 py-1.5 rounded-md flex items-center space-x-1.5 bg-purple-950/80 text-white shadow-inner transition'
                    : 'w-full px-2 py-1.5 rounded-md flex items-center space-x-1.5 text-purple-200 hover:bg-white/10 transition';
            });
            const label = document.getElementById('plinko-play-label');
            if (label) {
                label.innerText = mode === 'Auto' ? (plinkoAutoTimer ? 'STOP' : 'AUTO') : 'PLAY';
            }
            if (mode !== 'Auto') {
                clearTimeout(plinkoAutoTimer);
                plinkoAutoTimer = null;
            }
        }

        function updatePlinkoBetDisplay() {
            const el = document.getElementById('plinko-bet-display');
            if (el) {
                el.innerText = `${plinkoBetAmount.toFixed(2)} LKR`;
            }
        }

        function setPlinkoBetAmount(val) {
            plinkoBetAmount = Math.max(20, parseFloat(val) || 20);
            updatePlinkoBetDisplay();
        }

        function stepPlinkoBetAmount(delta) {
            plinkoBetAmount = Math.max(20, parseFloat((plinkoBetAmount + delta).toFixed(2)));
            updatePlinkoBetDisplay();
        }

        function setPlinkoMaxBet() {
            if (!currentUser) return;
            const bal = Math.max(20, Math.floor(parseFloat(currentUser.balance)));
            plinkoBetAmount = bal;
            updatePlinkoBetDisplay();
        }

        function renderPlinkoLinesSelector() {
            const listEl = document.getElementById('plinko-lines-list');
            if (!listEl) return;
            const counts = [8, 9, 10, 11, 12, 13, 14, 15, 16];
            listEl.innerHTML = counts.map(n => {
                const active = n === plinkoLines;
                return `<button type="button" onclick="selectPlinkoLines(${n})" class="leading-tight px-1 py-[1px] rounded ${active ? 'text-white font-black bg-white/15 scale-105' : 'text-sky-200/75 hover:text-white'} transition">${n}</button>`;
            }).join('');
        }

        function selectPlinkoLines(n) {
            plinkoLines = n;
            renderPlinkoLinesSelector();
            renderPlinkoPegsAndBuckets();
        }

        function getPlinkoMultipliers(lines, risk) {
            const presets = {
                8: {
                    Normal: [5.6, 2.1, 1.1, 1, 0.5, 1, 1.1, 2.1, 5.6],
                    Low:    [2.1, 1.3, 1.1, 1, 0.7, 1, 1.1, 1.3, 2.1],
                    High:   [29, 4, 1.5, 0.3, 0.2, 0.3, 1.5, 4, 29]
                }
            };
            if (presets[lines] && presets[lines][risk]) {
                return presets[lines][risk];
            }
            const buckets = lines + 1;
            const mid = (buckets - 1) / 2;
            const edgeScale = risk === 'High' ? 3.2 : (risk === 'Low' ? 0.9 : 1.7);
            const centerVal = risk === 'High' ? 0.2 : (risk === 'Low' ? 0.8 : 0.5);
            const arr = [];
            for (let i = 0; i < buckets; i++) {
                const dist = Math.abs(i - mid) / Math.max(1, mid);
                const val = i === Math.floor(mid) && buckets % 2 === 1
                    ? centerVal
                    : parseFloat((centerVal + Math.pow(dist, 1.7) * edgeScale * (lines / 8)).toFixed(1));
                arr.push(val);
            }
            return arr;
        }

        function renderPlinkoPegsAndBuckets() {
            const pegContainer = document.getElementById('plinko-peg-container');
            const bucketsRow = document.getElementById('plinko-buckets-row');
            if (!pegContainer || !bucketsRow) return;

            const rows = Math.max(8, Math.min(16, Number(plinkoLines) || 8));
            const width = pegContainer.clientWidth || 300;
            const height = pegContainer.clientHeight || 280;

            let pegsHtml = '';
            const topPad = 14;
            const usableH = height - topPad - 12;
            const rowStep = usableH / Math.max(1, rows - 1);

            for (let r = 0; r < rows; r++) {
                const pegsInRow = r + 3;
                const y = topPad + r * rowStep;
                const rowSpan = Math.min(width - 28, pegsInRow * 26);
                const startX = (width - rowSpan) / 2;
                const stepX = pegsInRow > 1 ? rowSpan / (pegsInRow - 1) : 0;

                for (let p = 0; p < pegsInRow; p++) {
                    const x = pegsInRow === 1 ? width / 2 : startX + p * stepX;
                    pegsHtml += `<span style="left:${x}px; top:${y}px;" class="w-2 h-2 rounded-full bg-white/95 shadow-[0_0_6px_rgba(255,255,255,0.85)] -translate-x-1/2 -translate-y-1/2 absolute pointer-events-none"></span>`;
                }
            }
            pegContainer.innerHTML = pegsHtml;

            const mults = getPlinkoMultipliers(plinkoLines, plinkoRisk);
            bucketsRow.style.gridTemplateColumns = `repeat(${mults.length}, minmax(0, 1fr))`;

            bucketsRow.innerHTML = mults.map((m, idx) => {
                let bgClass = 'bg-amber-400 text-slate-950 border-amber-200';
                if (m >= 10) bgClass = 'bg-rose-600 text-white border-rose-300';
                else if (m >= 2) bgClass = 'bg-orange-500 text-white border-orange-200';
                else if (m < 1) bgClass = 'bg-yellow-300 text-slate-950 border-yellow-100';

                return `<div id="plinko-bucket-${idx}" class="py-1.5 rounded-md border ${bgClass} text-[10px] font-black text-center shadow transition-transform">${m}</div>`;
            }).join('');
        }

        function handlePlinkoPlayClick() {
            if (!currentUser) {
                navigateTo('register');
                return;
            }
            if (plinkoBetMode === 'Auto') {
                if (plinkoAutoTimer) {
                    clearTimeout(plinkoAutoTimer);
                    plinkoAutoTimer = null;
                    document.getElementById('plinko-play-label').innerText = 'AUTO';
                    return;
                }
                document.getElementById('plinko-play-label').innerText = 'STOP';
                const runAutoBall = () => {
                    dropSinglePlinkoBall();
                    plinkoAutoTimer = setTimeout(runAutoBall, 1150);
                };
                runAutoBall();
                return;
            }
            dropSinglePlinkoBall();
        }

        function dropSinglePlinkoBall() {
            if (!currentUser) return;
            const stake = plinkoBetAmount;
            if (isNaN(stake) || stake < 20) return;
            if (parseFloat(currentUser.balance) < stake) {
                openDepositNoticeModal();
                clearTimeout(plinkoAutoTimer);
                plinkoAutoTimer = null;
                if (plinkoBetMode === 'Auto') document.getElementById('plinko-play-label').innerText = 'AUTO';
                return;
            }

            currentUser.balance = parseFloat((parseFloat(currentUser.balance) - stake).toFixed(2));
            saveCurrentUserBalance();

            const pegContainer = document.getElementById('plinko-peg-container');
            const mults = getPlinkoMultipliers(plinkoLines, plinkoRisk);
            const bucketCount = mults.length;
            const rows = Math.max(8, Math.min(16, Number(plinkoLines) || 8));
            const width = pegContainer.clientWidth || 300;
            const height = pegContainer.clientHeight || 280;

            const ball = document.createElement('div');
            ball.className = 'w-3.5 h-3.5 rounded-full bg-pink-500 border border-pink-200 shadow-[0_0_10px_#ec4899] -translate-x-1/2 -translate-y-1/2 absolute z-20 pointer-events-none';
            ball.style.left = (width / 2) + 'px';
            ball.style.top = '6px';
            pegContainer.appendChild(ball);

            let posX = width / 2;
            let step = 0;
            const steps = rows;
            const stepDelay = 75;

            const moveIv = setInterval(() => {
                step++;
                const dir = Math.random() < 0.5 ? -1 : 1;
                const spread = (width * 0.36) / steps;
                posX = Math.max(18, Math.min(width - 18, posX + dir * spread));
                const posY = 8 + (step / steps) * (height - 14);
                ball.style.left = posX + 'px';
                ball.style.top = posY + 'px';

                if (step >= steps) {
                    clearInterval(moveIv);
                    setTimeout(() => ball.remove(), 180);

                    const ratio = Math.max(0, Math.min(0.999, (posX - 14) / Math.max(1, width - 28)));
                    const bucketIdx = Math.min(bucketCount - 1, Math.floor(ratio * bucketCount));
                    const mult = mults[bucketIdx];
                    const payout = parseFloat((stake * mult).toFixed(2));

                    if (payout > 0) {
                        currentUser.balance = parseFloat((parseFloat(currentUser.balance) + payout).toFixed(2));
                        saveCurrentUserBalance();
                    }

                    plinkoLastWin = payout;
                    const winPill = document.getElementById('plinko-last-win-pill');
                    if (winPill) {
                        winPill.innerText = payout > 0 ? `+${payout.toFixed(2)} LKR (${mult}x)` : `${mult}x`;
                    }

                    const bucketEl = document.getElementById('plinko-bucket-' + bucketIdx);
                    if (bucketEl) {
                        bucketEl.classList.add('scale-110', 'ring-2', 'ring-white');
                        setTimeout(() => bucketEl.classList.remove('scale-110', 'ring-2', 'ring-white'), 350);
                    }
                }
            }, stepDelay);
        }

        // ==================== CRASH GAME ENGINE ====================
        function startCrashEngine() {
            stopCrashEngine();
            crashPhase = 'loading';
            crashLoadPct = 0;
            crashCountdownSec = 6;
            crashMult = 1.00;
            crashCrashPoint = generateCrashPoint();
            initCrashLiveFeed();

            document.getElementById('crash-ring-loader').classList.remove('hidden');
            document.getElementById('crash-flight-stage').classList.add('hidden');
            document.getElementById('crash-ring-pct').innerText = '0%';
            document.getElementById('crash-ring-progress').setAttribute('stroke-dashoffset', '289.03');

            [1, 2, 3].forEach(slot => {
                crashSlots[slot].activeAmt = null;
                crashSlots[slot].cashed = false;
                renderCrashSlotButton(slot);
            });

            crashEngineTimer = setInterval(() => {
                if (crashPhase === 'loading') {
                    crashLoadPct += 20;
                    const pct = Math.min(100, crashLoadPct);
                    document.getElementById('crash-ring-pct').innerText = pct + '%';
                    const offset = 289.03 * (1 - pct / 100);
                    document.getElementById('crash-ring-progress').setAttribute('stroke-dashoffset', offset.toFixed(2));

                    if (pct >= 100) {
                        crashPhase = 'countdown';
                        crashCountdownSec = 6;
                        document.getElementById('crash-ring-loader').classList.add('hidden');
                        document.getElementById('crash-flight-stage').classList.remove('hidden');
                        document.getElementById('crash-countdown-ring').classList.remove('hidden');
                        document.getElementById('crash-live-mult-wrap').classList.add('hidden');
                        document.getElementById('crash-plane-sprite').classList.add('hidden');
                        document.getElementById('crash-end-banner').classList.add('hidden');
                        document.getElementById('crash-cd-num').innerText = crashCountdownSec;
                        document.getElementById('crash-cd-arc').setAttribute('stroke-dashoffset', '0');
                        [1, 2, 3].forEach(s => renderCrashSlotButton(s));
                    }
                } else if (crashPhase === 'countdown') {
                    crashCountdownSec -= 1;
                    if (crashCountdownSec > 0) {
                        document.getElementById('crash-cd-num').innerText = crashCountdownSec;
                        const remOffset = 144.51 * (1 - crashCountdownSec / 6);
                        document.getElementById('crash-cd-arc').setAttribute('stroke-dashoffset', remOffset.toFixed(2));
                    } else {
                        launchCrashFlight();
                    }
                } else if (crashPhase === 'flying') {
                    crashMult = parseFloat((crashMult + 0.04 + crashMult * 0.015).toFixed(2));
                    document.getElementById('crash-live-mult').innerText = crashMult.toFixed(2) + 'x';

                    const progress = Math.min(1, (crashMult - 1) / 3.5);
                    const leftPct = 14 + progress * 64;
                    const topPct = 72 - progress * 46;
                    const plane = document.getElementById('crash-plane-sprite');
                    plane.style.left = leftPct + '%';
                    plane.style.top = topPct + '%';

                    [1, 2, 3].forEach(s => {
                        if (crashSlots[s].activeAmt && !crashSlots[s].cashed) {
                            renderCrashSlotButton(s);
                        }
                    });

                    tickCrashLiveFeed(false);

                    if (crashMult >= crashCrashPoint) {
                        triggerCrashEnd();
                    }
                } else if (crashPhase === 'crashed') {
                    crashCountdownSec -= 1;
                    if (crashCountdownSec <= 0) {
                        startNextCrashCountdown();
                    }
                }
            }, 320);
        }

        function stopCrashEngine() {
            if (crashEngineTimer) {
                clearInterval(crashEngineTimer);
                crashEngineTimer = null;
            }
        }

        function generateCrashPoint() {
            const r = Math.random();
            if (r < 0.35) return parseFloat((1.05 + Math.random() * 0.45).toFixed(2));
            if (r < 0.78) return parseFloat((1.50 + Math.random() * 1.60).toFixed(2));
            return parseFloat((3.10 + Math.random() * 4.50).toFixed(2));
        }

        function launchCrashFlight() {
            crashPhase = 'flying';
            crashMult = 1.00;
            crashCrashPoint = generateCrashPoint();

            document.getElementById('crash-countdown-ring').classList.add('hidden');
            document.getElementById('crash-live-mult-wrap').classList.remove('hidden');
            document.getElementById('crash-plane-sprite').classList.remove('hidden');
            document.getElementById('crash-end-banner').classList.add('hidden');
            document.getElementById('crash-live-mult').innerText = '1.00x';
            document.getElementById('crash-plane-sprite').style.left = '14%';
            document.getElementById('crash-plane-sprite').style.top = '72%';

            [1, 2, 3].forEach(slot => {
                const st = crashSlots[slot];
                st.activeAmt = null;
                st.cashed = false;

                if (st.queuedAmt !== null) {
                    st.activeAmt = st.queuedAmt;
                    st.queuedAmt = null;
                } else if (st.auto && currentUser) {
                    const desired = parseFloat(document.getElementById('crash-amt-' + slot).value) || 200;
                    if (desired >= 20 && parseFloat(currentUser.balance) >= desired) {
                        currentUser.balance = parseFloat((parseFloat(currentUser.balance) - desired).toFixed(2));
                        saveCurrentUserBalance();
                        st.activeAmt = desired;
                        recordCrashBetHistory(desired, 'AUTO');
                    }
                }
                renderCrashSlotButton(slot);
            });
        }

        function triggerCrashEnd() {
            crashPhase = 'crashed';
            crashCountdownSec = 5;
            document.getElementById('crash-plane-sprite').classList.add('hidden');
            document.getElementById('crash-end-mult').innerText = crashCrashPoint.toFixed(2) + 'x';
            document.getElementById('crash-end-banner').classList.remove('hidden');

            [1, 2, 3].forEach(slot => {
                const st = crashSlots[slot];
                if (st.activeAmt && !st.cashed) {
                    updateCrashHistoryOutcome(st.activeAmt, 'Lost', 0);
                }
                st.activeAmt = null;
                st.cashed = false;
                renderCrashSlotButton(slot);
            });

            tickCrashLiveFeed(true);
        }

        function startNextCrashCountdown() {
            crashPhase = 'countdown';
            crashCountdownSec = 6;
            crashMult = 1.00;
            document.getElementById('crash-end-banner').classList.add('hidden');
            document.getElementById('crash-live-mult-wrap').classList.add('hidden');
            document.getElementById('crash-plane-sprite').classList.add('hidden');
            document.getElementById('crash-countdown-ring').classList.remove('hidden');
            document.getElementById('crash-cd-num').innerText = crashCountdownSec;
            document.getElementById('crash-cd-arc').setAttribute('stroke-dashoffset', '0');
            [1, 2, 3].forEach(slot => renderCrashSlotButton(slot));
        }

        function setCrashStake(slot, val) {
            document.getElementById('crash-amt-' + slot).value = val;
        }

        function clearCrashStake(slot) {
            document.getElementById('crash-amt-' + slot).value = '';
        }

        function resetCrashCard(slot) {
            const st = crashSlots[slot];
            if (st.queuedAmt !== null && currentUser) {
                currentUser.balance = parseFloat((parseFloat(currentUser.balance) + st.queuedAmt).toFixed(2));
                saveCurrentUserBalance();
                st.queuedAmt = null;
            }
            st.auto = false;
            const autoBtn = document.getElementById('crash-auto-btn-' + slot);
            if (autoBtn) {
                autoBtn.classList.remove('bg-amber-600', 'text-white', 'border-amber-300');
                autoBtn.classList.add('bg-[#243754]', 'text-slate-200', 'border-white/10');
                autoBtn.innerHTML = 'ENABLE<br>AUTOPLAY';
            }
            document.getElementById('crash-amt-' + slot).value = '200';
            renderCrashSlotButton(slot);
        }

        function toggleCrashAuto(slot) {
            const st = crashSlots[slot];
            st.auto = !st.auto;
            const autoBtn = document.getElementById('crash-auto-btn-' + slot);
            if (autoBtn) {
                if (st.auto) {
                    autoBtn.classList.remove('bg-[#243754]', 'text-slate-200', 'border-white/10');
                    autoBtn.classList.add('bg-amber-600', 'text-white', 'border-amber-300');
                    autoBtn.innerHTML = 'AUTOPLAY<br>ACTIVE';
                } else {
                    autoBtn.classList.remove('bg-amber-600', 'text-white', 'border-amber-300');
                    autoBtn.classList.add('bg-[#243754]', 'text-slate-200', 'border-white/10');
                    autoBtn.innerHTML = 'ENABLE<br>AUTOPLAY';
                }
            }
        }

        function toggleExtraCrashBetSlot() {
            crashExtraSlotVisible = !crashExtraSlotVisible;
            const panel3 = document.getElementById('crash-bet-panel-3');
            const addBtn = document.getElementById('crash-add-bet-btn');
            if (panel3) panel3.classList.toggle('hidden', !crashExtraSlotVisible);
            if (addBtn) {
                addBtn.innerHTML = crashExtraSlotVisible
                    ? '<span>- HIDE EXTRA BET</span>'
                    : '<span>+ ADD BET</span>';
            }
        }

        function handleCrashSlotClick(slot) {
            if (!currentUser) {
                navigateTo('register');
                return;
            }
            const st = crashSlots[slot];

            if (crashPhase === 'flying' && st.activeAmt && !st.cashed) {
                const winAmt = parseFloat((st.activeAmt * crashMult).toFixed(2));
                currentUser.balance = parseFloat((parseFloat(currentUser.balance) + winAmt).toFixed(2));
                saveCurrentUserBalance();

                st.cashed = true;
                crashTotalWinsSum = parseFloat((crashTotalWinsSum + winAmt).toFixed(2));
                updateCrashStatsHeader();
                updateCrashHistoryOutcome(st.activeAmt, `Cashed @ ${crashMult.toFixed(2)}x`, winAmt);
                st.activeAmt = null;
                renderCrashSlotButton(slot);
                return;
            }

            if (st.queuedAmt !== null) {
                currentUser.balance = parseFloat((parseFloat(currentUser.balance) + st.queuedAmt).toFixed(2));
                saveCurrentUserBalance();
                st.queuedAmt = null;
                renderCrashSlotButton(slot);
                return;
            }

            const stake = parseFloat(document.getElementById('crash-amt-' + slot).value);
            if (isNaN(stake) || stake < 20) {
                showNotFoundCard('Minimum bet is 20 LKR');
                return;
            }
            if (parseFloat(currentUser.balance) < stake) {
                openDepositNoticeModal();
                return;
            }

            currentUser.balance = parseFloat((parseFloat(currentUser.balance) - stake).toFixed(2));
            saveCurrentUserBalance();

            st.queuedAmt = stake;
            crashBetsCountNum += 1;
            crashTotalBetsSum = parseFloat((crashTotalBetsSum + stake).toFixed(2));
            updateCrashStatsHeader();
            recordCrashBetHistory(stake, crashPhase === 'countdown' ? 'Current Round' : 'Next Round');
            renderCrashSlotButton(slot);
        }

        function renderCrashSlotButton(slot) {
            const btn = document.getElementById('crash-action-btn-' + slot);
            const sub = document.getElementById('crash-action-sub-' + slot);
            if (!btn || !sub) return;
            const titleSpan = btn.querySelector('span:first-child');
            const st = crashSlots[slot];

            if (crashPhase === 'flying' && st.activeAmt && !st.cashed) {
                const liveWin = (st.activeAmt * crashMult).toFixed(2);
                btn.className = 'flex-1 min-h-[3.5rem] rounded-md bg-gradient-to-b from-[#22c55e] to-[#15803d] hover:from-[#4ade80] hover:to-[#16a34a] text-white font-black uppercase tracking-wide shadow-md flex flex-col items-center justify-center px-1 transition active:scale-[0.98]';
                titleSpan.innerText = 'CASHOUT';
                sub.innerText = `${liveWin} LKR`;
            } else if (st.queuedAmt !== null) {
                btn.className = 'flex-1 min-h-[3.5rem] rounded-md bg-gradient-to-b from-[#e11d48] to-[#9f1239] hover:from-[#f43f5e] hover:to-[#be123c] text-white font-black uppercase tracking-wide shadow-md flex flex-col items-center justify-center px-1 transition active:scale-[0.98]';
                titleSpan.innerText = 'CANCEL BET';
                sub.innerText = `${st.queuedAmt.toFixed(0)} LKR Queued`;
            } else {
                btn.className = 'flex-1 min-h-[3.5rem] rounded-md bg-gradient-to-b from-[#f97316] to-[#ea580c] hover:from-[#fb923c] hover:to-[#f97316] text-white font-black uppercase tracking-wide shadow-md flex flex-col items-center justify-center px-1 transition active:scale-[0.98]';
                titleSpan.innerText = 'PLACE A BET';
                sub.innerText = crashPhase === 'countdown' ? '(on the current round)' : '(on the next round)';
            }
        }

        function initCrashLiveFeed() {
            const sampleUsers = ['***6054', '***6061', '***5751', '***7834', '***8728', '***3487', '***3032'];
            const sampleBets = ['1,400', '400', '1,000', '3,000', '2,000', '5,000', '600'];
            crashLiveBetsRows = sampleUsers.map((u, idx) => ({
                user: u,
                bet: sampleBets[idx % sampleBets.length],
                cashed: false,
                odds: '—',
                win: '—'
            }));
            renderCrashLiveFeed();
            updateCrashStatsHeader();
        }

        function tickCrashLiveFeed(isEnd) {
            crashLiveBetsRows.forEach(row => {
                if (!row.cashed && !isEnd && Math.random() < 0.24) {
                    row.cashed = true;
                    row.odds = crashMult.toFixed(2) + 'x';
                    const numericBet = parseFloat(row.bet.replace(/,/g, '')) || 400;
                    const winVal = numericBet * crashMult;
                    row.win = winVal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
                    crashTotalWinsSum = parseFloat((crashTotalWinsSum + winVal).toFixed(2));
                }
            });
            renderCrashLiveFeed();
            updateCrashStatsHeader();
        }

        function renderCrashLiveFeed() {
            const tbody = document.getElementById('crash-live-bets-tbody');
            if (!tbody) return;
            tbody.innerHTML = crashLiveBetsRows.map(r => {
                const winClass = r.cashed ? 'text-[#22c55e] font-extrabold' : 'text-slate-400';
                return `
                    <tr class="hover:bg-white/[0.03]">
                        <td class="py-2.5 px-3 font-bold text-slate-200">${r.user}</td>
                        <td class="py-2.5 px-2 text-center font-extrabold ${r.cashed ? 'text-amber-300' : 'text-slate-400'}">${r.odds}</td>
                        <td class="py-2.5 px-2 text-right font-bold text-slate-200">${r.bet}</td>
                        <td class="py-2.5 px-3 text-right ${winClass}">${r.win}</td>
                    </tr>
                `;
            }).join('');
        }

        function updateCrashStatsHeader() {
            const cEl = document.getElementById('crash-stat-count');
            const bEl = document.getElementById('crash-stat-total-bet');
            const wEl = document.getElementById('crash-stat-total-win');
            if (cEl) cEl.innerHTML = `<i class="fas fa-user mr-1 text-[10px]"></i>${crashBetsCountNum}`;
            if (bEl) bEl.innerHTML = `<i class="fas fa-coins mr-1 text-[10px]"></i>${crashTotalBetsSum.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} LKR`;
            if (wEl) wEl.innerHTML = `<i class="fas fa-trophy mr-1 text-[10px]"></i>${crashTotalWinsSum.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} LKR`;
        }

        function recordCrashBetHistory(amt, status) {
            myCrashHistory.unshift({
                time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
                stake: amt.toFixed(2),
                status: status,
                win: 0
            });
            if (myCrashHistory.length > 25) myCrashHistory.pop();
            localStorage.setItem('smbet_my_crash_history', JSON.stringify(myCrashHistory));
        }

        function updateCrashHistoryOutcome(amt, status, win) {
            const idx = myCrashHistory.findIndex(item => parseFloat(item.stake) === parseFloat(amt.toFixed(2)) && (item.status === 'Next Round' || item.status === 'Current Round' || item.status === 'AUTO'));
            if (idx !== -1) {
                myCrashHistory[idx].status = status;
                myCrashHistory[idx].win = win;
                localStorage.setItem('smbet_my_crash_history', JSON.stringify(myCrashHistory));
            }
        }

        function openCrashHistoryModal() {
            const body = document.getElementById('crash-history-modal-body');
            if (myCrashHistory.length === 0) {
                body.innerHTML = `
                    <div class="w-16 h-16 rounded-2xl bg-white/10 border border-white/15 flex items-center justify-center text-slate-300 text-2xl mb-3">
                        <i class="fas fa-search"></i>
                    </div>
                    <p class="text-sm font-bold text-slate-200">You haven't placed any bets yet</p>
                `;
            } else {
                body.className = 'p-3 max-h-72 overflow-y-auto space-y-2 text-left';
                body.innerHTML = myCrashHistory.map(h => {
                    const isWon = parseFloat(h.win) > 0;
                    return `
                        <div class="bg-[#121c2d] border border-white/10 rounded-lg p-2.5 flex items-center justify-between text-xs">
                            <div>
                                <span class="font-extrabold text-white block">${parseFloat(h.stake).toFixed(2)} LKR</span>
                                <span class="text-[10px] text-slate-400">${h.time} • ${h.status}</span>
                            </div>
                            <span class="font-black ${isWon ? 'text-emerald-400' : 'text-rose-400'}">
                                ${isWon ? '+' + parseFloat(h.win).toFixed(2) + ' LKR' : '0.00 LKR'}
                            </span>
                        </div>
                    `;
                }).join('');
            }
            document.getElementById('crash-history-modal').classList.remove('hidden');
        }

        function closeCrashHistoryModal() {
            document.getElementById('crash-history-modal').classList.add('hidden');
        }

        function openCrashTcModal() {
            document.getElementById('crash-tc-modal').classList.remove('hidden');
        }

        function closeCrashTcModal() {
            document.getElementById('crash-tc-modal').classList.add('hidden');
        }

        // ==================== FULL SCREEN AVIATOR ENGINE ====================
        function openAviatorGame() {
            if (!currentUser) {
                navigateTo('register');
                return;
            }
            stopAviatorLoops();
            navigateTo('aviator');
            updateBalancesUI();

            document.getElementById('aviator-splash-spribe').classList.remove('hidden');
            document.getElementById('aviator-splash-connection').classList.add('hidden');
            document.getElementById('aviator-active-ui').classList.add('hidden');
            document.getElementById('aviator-dropdown-menu').classList.add('hidden');

            setTimeout(() => {
                if (document.getElementById('screen-aviator').classList.contains('hidden')) return;
                document.getElementById('aviator-splash-spribe').classList.add('hidden');
                document.getElementById('aviator-splash-connection').classList.remove('hidden');

                setTimeout(() => {
                    if (document.getElementById('screen-aviator').classList.contains('hidden')) return;
                    document.getElementById('aviator-splash-connection').classList.add('hidden');
                    document.getElementById('aviator-active-ui').classList.remove('hidden');
                    startAviatorFlightRound();
                }, 700);
            }, 950);
        }

        function exitAviatorToHome() {
            stopAviatorLoops();
            document.getElementById('aviator-dropdown-menu').classList.add('hidden');
            navigateTo('app');
        }

        function stopAviatorLoops() {
            clearInterval(avFlightTimer);
            clearInterval(avWaitTimer);
            avFlightTimer = null;
            avWaitTimer = null;
        }

        function toggleAviatorMenu() {
            document.getElementById('aviator-dropdown-menu').classList.toggle('hidden');
        }

        function setAvMode(box, mode) {
            const betBtn = document.getElementById(`av-mode-bet-${box}`);
            const autoBtn = document.getElementById(`av-mode-auto-${box}`);
            if (mode === 'bet') {
                betBtn.className = 'bg-[#2c2f36] text-white px-5 py-1 rounded-full';
                autoBtn.className = 'text-gray-400 px-5 py-1 rounded-full';
            } else {
                autoBtn.className = 'bg-[#2c2f36] text-white px-5 py-1 rounded-full';
                betBtn.className = 'text-gray-400 px-5 py-1 rounded-full';
            }
        }

        function stepAvAmt(box, delta) {
            const inp = document.getElementById(`av-amt-${box}`);
            const current = parseFloat(inp.value) || 20;
            const next = Math.max(20, current + delta);
            inp.value = next.toFixed(2);
            syncAvBetButtonLabel(box);
        }

        function setAvAmt(box, val) {
            const inp = document.getElementById(`av-amt-${box}`);
            inp.value = parseFloat(val).toFixed(2);
            syncAvBetButtonLabel(box);
        }

        function syncAvBetButtonLabel(box) {
            const b = avBets[box];
            if (!b) {
                const amt = parseFloat(document.getElementById(`av-amt-${box}`).value) || 20;
                document.getElementById(`av-btn-sub-${box}`).innerText = `${amt.toFixed(2)} LKR`;
            }
        }

        function startAviatorFlightRound() {
            stopAviatorLoops();
            avPhase = 'flying';
            avMult = 1.00;
            const r = Math.random();
            if (r < 0.35) avCrashAt = parseFloat((1.05 + Math.random() * 0.35).toFixed(2));
            else if (r < 0.78) avCrashAt = parseFloat((1.45 + Math.random() * 1.4).toFixed(2));
            else avCrashAt = parseFloat((2.90 + Math.random() * 4.5).toFixed(2));

            document.getElementById('av-waiting-box').classList.add('hidden');
            document.getElementById('av-flewaway-box').classList.add('hidden');
            document.getElementById('av-flight-box').classList.remove('hidden');
            document.getElementById('av-mult-display').innerText = '1.00x';
            document.getElementById('av-plane').style.left = '52%';
            document.getElementById('av-plane').style.top = '52%';

            [1, 2].forEach(box => {
                if (avBets[box] && avBets[box].status === 'queued') {
                    avBets[box].status = 'active';
                }
                renderAvBoxButton(box);
            });

            avFlightTimer = setInterval(() => {
                avMult = parseFloat((avMult + 0.03 + avMult * 0.012).toFixed(2));
                document.getElementById('av-mult-display').innerText = avMult.toFixed(2) + 'x';

                const progress = Math.min(1, (avMult - 1) / 3);
                const planeLeft = 52 + progress * 24;
                const planeTop = 52 - progress * 26;
                document.getElementById('av-plane').style.left = planeLeft + '%';
                document.getElementById('av-plane').style.top = planeTop + '%';

                const endX = Math.min(370, 220 + progress * 140);
                const endY = Math.max(45, 150 - progress * 95);
                document.getElementById('av-curve-line').setAttribute('d', `M 0 260 Q 130 245 ${endX} ${endY}`);
                document.getElementById('av-curve-area').setAttribute('d', `M 0 260 Q 130 245 ${endX} ${endY} L ${endX} 260 Z`);

                [1, 2].forEach(box => {
                    if (avBets[box] && avBets[box].status === 'active') {
                        renderAvBoxButton(box);
                    }
                });

                if (avMult >= avCrashAt) {
                    triggerAviatorCrash();
                }
            }, 95);
        }

        function triggerAviatorCrash() {
            stopAviatorLoops();
            avPhase = 'crashed';
            document.getElementById('av-flew-mult').innerText = avCrashAt.toFixed(2) + 'x';
            document.getElementById('av-flewaway-box').classList.remove('hidden');

            const chips = document.getElementById('aviator-history-chips');
            const chip = document.createElement('span');
            let cls = 'bg-blue-900/50 text-blue-300';
            if (avCrashAt >= 5) cls = 'bg-pink-900/50 text-pink-300';
            else if (avCrashAt >= 2) cls = 'bg-purple-900/50 text-purple-300';
            chip.className = `px-2.5 py-0.5 rounded-full ${cls} shrink-0`;
            chip.innerText = avCrashAt.toFixed(2) + 'x';
            chips.prepend(chip);

            [1, 2].forEach(box => {
                const b = avBets[box];
                if (b && b.status === 'active') {
                    recordAviatorHistory(b.amount, 0, avCrashAt.toFixed(2) + 'x (Flew Away)');
                    avBets[box] = null;
                }
                renderAvBoxButton(box);
            });

            let sec = 4;
            document.getElementById('av-countdown').innerText = sec + 's';
            setTimeout(() => {
                if (document.getElementById('screen-aviator').classList.contains('hidden')) return;
                document.getElementById('av-flewaway-box').classList.add('hidden');
                document.getElementById('av-waiting-box').classList.remove('hidden');

                avWaitTimer = setInterval(() => {
                    sec--;
                    if (sec > 0) {
                        document.getElementById('av-countdown').innerText = sec + 's';
                    } else {
                        clearInterval(avWaitTimer);
                        startAviatorFlightRound();
                    }
                }, 1000);
            }, 900);
        }

        function handleAviatorAction(box) {
            if (!currentUser) return;
            const b = avBets[box];

            if (b && b.status === 'active' && avPhase === 'flying') {
                const winAmt = parseFloat((b.amount * avMult).toFixed(2));
                currentUser.balance = parseFloat((parseFloat(currentUser.balance) + winAmt).toFixed(2));
                saveCurrentUserBalance();

                const totWinEl = document.getElementById('av-total-win-lkr');
                const curTot = parseFloat(totWinEl.innerText.replace(/,/g, '')) || 307792.06;
                totWinEl.innerText = (curTot + winAmt).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

                recordAviatorHistory(b.amount, winAmt, avMult.toFixed(2) + 'x');
                avBets[box] = null;
                renderAvBoxButton(box);
                return;
            }

            if (b && b.status === 'queued') {
                currentUser.balance = parseFloat((parseFloat(currentUser.balance) + b.amount).toFixed(2));
                saveCurrentUserBalance();
                avBets[box] = null;
                renderAvBoxButton(box);
                return;
            }

            const amt = parseFloat(document.getElementById(`av-amt-${box}`).value);
            if (isNaN(amt) || amt < 20) return;
            if (parseFloat(currentUser.balance) < amt) {
                openDepositNoticeModal();
                return;
            }

            currentUser.balance = parseFloat((parseFloat(currentUser.balance) - amt).toFixed(2));
            saveCurrentUserBalance();

            if (avPhase === 'crashed') {
                avBets[box] = { amount: amt, status: 'queued' };
            } else {
                avBets[box] = { amount: amt, status: 'active' };
            }
            renderAvBoxButton(box);
        }

        function renderAvBoxButton(box) {
            const btn = document.getElementById(`av-btn-${box}`);
            const sub = document.getElementById(`av-btn-sub-${box}`);
            const titleSpan = btn.querySelector('span:first-child');
            const b = avBets[box];

            if (b && b.status === 'active' && avPhase === 'flying') {
                const potentialWin = (b.amount * avMult).toFixed(2);
                btn.className = 'w-full h-24 bg-[#e11d48] hover:bg-[#be123c] border-2 border-red-300/60 rounded-2xl shadow-lg flex flex-col items-center justify-center text-white transition active:scale-[0.98]';
                titleSpan.innerText = 'Cash Out';
                sub.innerText = `${potentialWin} LKR`;
            } else if (b && b.status === 'queued') {
                btn.className = 'w-full h-24 bg-amber-600 hover:bg-amber-700 border-2 border-amber-300/60 rounded-2xl shadow-lg flex flex-col items-center justify-center text-white transition active:scale-[0.98]';
                titleSpan.innerText = 'Cancel';
                sub.innerText = `Waiting (${b.amount.toFixed(2)} LKR)`;
            } else {
                const amt = parseFloat(document.getElementById(`av-amt-${box}`).value) || 20;
                btn.className = 'w-full h-24 aviator-green-btn border-2 border-[#4ade80]/50 rounded-2xl shadow-lg flex flex-col items-center justify-center text-white transition active:scale-[0.98]';
                titleSpan.innerText = 'Bet';
                sub.innerText = `${amt.toFixed(2)} LKR`;
            }
        }

        function recordAviatorHistory(betAmt, winAmt, multLabel) {
            myAviatorHistory.unshift({
                time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
                bet: betAmt.toFixed(2),
                win: winAmt.toFixed(2),
                mult: multLabel,
                won: winAmt > 0
            });
            if (myAviatorHistory.length > 30) myAviatorHistory.pop();
            localStorage.setItem('smbet_my_aviator_history', JSON.stringify(myAviatorHistory));
        }

        function openAviatorHistoryModal() {
            const body = document.getElementById('av-history-body');
            if (myAviatorHistory.length === 0) {
                body.innerHTML = '<p class="text-gray-400 text-center py-6">No Aviator bets placed yet.</p>';
            } else {
                body.innerHTML = myAviatorHistory.map(item => `
                    <div class="bg-[#25272d] rounded-lg p-3 flex justify-between items-center border border-white/10">
                        <div>
                            <span class="font-extrabold text-white block">Bet: ${item.bet} LKR</span>
                            <span class="text-[11px] text-gray-400">${item.time} • ${item.mult}</span>
                        </div>
                        <span class="font-extrabold text-sm ${item.won ? 'text-[#22c55e]' : 'text-red-400'}">
                            ${item.won ? '+' + item.win + ' LKR' : '0.00 LKR'}
                        </span>
                    </div>
                `).join('');
            }
            document.getElementById('aviator-history-modal').classList.remove('hidden');
        }
    