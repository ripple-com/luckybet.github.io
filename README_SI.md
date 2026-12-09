# SM BET Wallet Integration — Player + Agent

මෙම පැකේජය ඔබ ලබාදුන් `index.html` සහ `indexd.html` මත පදනම්ව සකස් කළ integration draft එකකි.

## ඇතුළත් වෙනස්කම්
- Player website එකේ Profile ID allocation එක `ensurePlayerProfile` Cloud Function වෙත මාරු කර ඇත.
- Player wallet එක Firestore snapshot එකෙන් read-only ලෙස පෙන්වයි. Browser එකෙන් `players` balance create/update කිරීම ඉවත් කර ඇත.
- Player withdrawal request එක server-side transaction එකකින් balance reserve කරයි; පැය 24කින් කල් ඉකුත් වන, එක් වරක් පමණක් පෙන්වන `WD-######` code එක server එකෙන් සාදයි. Firestore තුළ code hash එක පමණක් ගබඩා කරයි; code එක browser localStorage තුළ save නොකරයි. Page එක refresh කළොත් code එක නැවත ලබාගත නොහැක.
- Agent deposit එක server-side transaction එකකින් agent float අඩු කර player wallet වැඩි කරයි; 5% commission එකද server එකෙන් ගණනය කරයි.
- Agent withdrawal එක player විසින් ලැබූ server-generated code, Profile ID සහ amount verify කරයි; request එක `PAID` ලෙස එක් වරක් පමණක් සලකුණු කරයි; 2% commission ගණනය කරයි.
- Agent float සහ commission balance localStorage වලින් නොව server-side `agents/{uid}` document එකෙන් පාලනය කරයි.
- Agent float top-up එක admin custom claim අවශ්‍ය Cloud Function එකකට මාරු කර ඇත.
- Browser-generated demo games / sports bets සඳහා wallet stake/payout actions අක්‍රිය කර ඇත. Real provider integration නොමැතිව ඒවාට real money භාවිතා නොකළ යුතුය.

## අතිශය වැදගත් — තවම production deploy කරන්න එපා
මෙය source integration draft එකක් පමණි. Firebase project එකට deploy කර නැත; live data migration හෝ production test කර නැත. 100% hack-proof බවට සහතිකයක් නොවේ.

### 1. Backup සහ දත්ත migration
1. Firestore export එකක් ගන්න.
2. දැනට තිබෙන සියලු `players/{profileId}` සහ `userProfiles/{uid}` documents reconcile කරන්න.
3. පැරණි `balance` decimal LKR field එකෙන් `balancePaisa` integer field එක සාදන්න: `round(balance * 100)`.
4. `agents/{uid}` docs වලට manager-approved initial float සහ commission values `floatBalancePaisa`, `commissionBalancePaisa` ලෙස server/Admin SDK මගින් migrate කරන්න. Browser localStorage හි Rs. 50,000 default එක සත්‍ය balance එකක් නොවේ; එය migrate නොකරන්න.
5. දත්ත mismatch හෝ duplicate Profile ID තිබේ නම් නව rules deploy කිරීමට පෙර reconcile කරන්න.

### 2. Firebase setup
- Project ID මෙම HTML තුළ `luckybet-ce14b` ලෙස ඇත. නිවැරදි project එකදැයි Firebase Console එකෙන් තහවුරු කරන්න.
- Firebase CLI project root එකේ `firebase init functions firestore` කර `functions/` සහ `firestore.rules` merge කරන්න.
- `functions/` තුළ `npm install` කරන්න (Node.js 20).
- Firebase Authentication providers, authorized domains, Firestore, Cloud Functions billing/Blaze requirements පරීක්ෂා කරන්න.

### 3. Admin setup
- Trusted admin UID එකට Firebase Admin SDK භාවිතයෙන් server-side custom claim `{ admin: true }` set කරන්න. Browser එකෙන් කිසිවිටෙක claim set නොකරන්න.
- Agent docs `agents/{uid}` හි `active: true` සහ Player withdrawal dropdown එකේ තෝරාගත් නමට හරියටම ගැළපෙන `agentLabel` field එක තිබිය යුතුය (උදා: `Agent Kasun — Colombo & West`).
- Agent float එක admin විසින් `adminTopUpAgentFloat` හරහා හෝ server-side migration එකකින් fund කළ යුතුය. Agent withdrawal routing සඳහා `agents/{uid}.agentLabel` නිවැරදිව සකස් කළ යුතුය. සාමාන්‍ය agent කෙනෙකුට තමන්ගේ float එක වැඩි කළ නොහැක.

### 4. Deploy කිරීමට පෙර test
- Firebase Emulator Suite භාවිතා කර profile creation, existing-profile migration, concurrent deposits, duplicate request IDs, insufficient agent float, invalid/used withdrawal code, double payment, commission calculation, player balance snapshots, unauthorized agent/admin calls පරීක්ෂා කරන්න.
- `firestore.rules` හි catch-all deny rule එක අනෙක් app collections වල reads/writes නවත්වනු ඇත. ඔබේ app එකේ අනෙක් collection rules ඒකාබද්ධ කර සම්පූර්ණයෙන් test කරන තුරු rules deploy නොකරන්න.
- Cloud Functions `enforceAppCheck` දැනට false කර ඇත, මන්ද දැනට HTML තුළ App Check site key එකක් සපයා නැත. Firebase App Check configure කර frontend token integration එක එකතු කළ පසු production වලදී `enforceAppCheck: true` කරන්න.

### 5. Games
දැනට තිබෙන Crash/Aviator/Plinko/Apple/Under-Over/mini-games බොහොමයක් browser `Math.random()` මත ප්‍රතිඵල හදන simulated games වේ. ඒවා provider-certified real games නොවේ. මෙම integration එකේ real-money game actions අක්‍රිය කර ඇත. Real games enable කිරීමට SOFTSWISS හෝ වෙනත් නීත්‍යානුකූල provider එකක API integration, signed callbacks, idempotent settlement සහ compliance approvals වෙනම අවශ්‍යයි.

### 6. Security & compliance
- Real-money betting සඳහා target country licensing, KYC/AML, age verification, responsible gambling, payment provider approvals සහ privacy requirements වෙනම සපුරාලන්න.
- Firebase API key frontend එකේ තිබීම සාමාන්‍ය Firebase web config එකේ කොටසකි; Security Rules, Authentication, App Check සහ server authorization නිවැරදිව තිබීම අත්‍යවශ්‍යය.
- Deploy කිරීමට පෙර professional security review සහ end-to-end tests කරන්න.
