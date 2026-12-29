# Истински акаунти и общ календар (Firebase, безплатно)

Сега сайтът е в **демо режим**: акаунтите и часовете стоят само в браузъра.
За да виждат всички едни и същи часове и логините да са истински:

1. Отиди на https://console.firebase.google.com → **Add project** → име `wanted-barbershop` (Analytics не трябва).
2. **Build → Authentication → Get started** → включи **Email/Password** и **Google**.
3. **Build → Firestore Database → Create database** → регион `eur3 (europe-west)` → production mode.
4. **Firestore → Rules**: копирай целия файл `firestore.rules` и натисни **Publish**.
5. **Project settings (⚙) → Your apps → Web (</>)** → регистрирай app → копирай обекта `firebaseConfig`.
6. В `store.js` смени `var FIREBASE = null;` с този обект. В `ADMIN_EMAILS` (и в `firestore.rules`) сложи имейла(ите) на бръснаря.
7. **Authentication → Settings → Authorized domains** → добави домейна на сайта (напр. `herra-dk.github.io`).
8. Регистрирай се в сайта с админ имейла → бутонът **Админ панел** се появява в акаунта.

Firestore ще поиска индекс при първото „Моите часове“; в конзолата (F12) има директен линк „create index“ — един клик.

Безплатният план стига с огромен запас (50 000 четения на ден).
