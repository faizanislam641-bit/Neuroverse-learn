# NEUROVERSE — Learning Platform v2

A full-stack Node.js + Express + SQLite learning platform starter. It includes 30 course tracks (4 guided lessons each), lesson completion/progress, English speaking transcript practice and writing feedback, reasoning practice, accounts, private leaderboard, admin announcements and billboard uploads, and email password recovery when SMTP is configured.

## Requirements
- Node.js 20+
- npm
- SMTP account for email password recovery

## Run locally
1. Extract the ZIP and open this folder in VS Code.
2. Copy `.env.example` to `.env`.
3. Set a unique `SESSION_SECRET` (at least 24 characters), `ADMIN_EMAIL`, and a strong `ADMIN_PASSWORD` (10+ characters).
4. Configure SMTP values if you want password reset emails to work. Without SMTP, recovery emails cannot be delivered.
5. In the VS Code terminal:

```powershell
npm.cmd install
npm.cmd start
```

6. Open `http://localhost:3000`.

## Main pages
- `/` — homepage, account, leaderboard and reasoning practice
- `/learn.html` — 30 learning tracks and 120 guided lessons
- `/english.html` — speaking transcript and writing practice
- `/admin.html` — admin tools (login using ADMIN_EMAIL and ADMIN_PASSWORD)

## Password recovery
Configure `APP_URL`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, and `SMTP_FROM`. Reset links are random, stored as SHA-256 hashes, expire after 30 minutes, and can only be used once. The public response does not reveal whether an email is registered. Test delivery with your SMTP provider before launch.

## Deployment
GitHub Pages cannot run the Express backend. Deploy the Node service to a host that supports persistent storage and environment variables. For Render, use the included `render.yaml` blueprint and a persistent disk. Set all secrets in the hosting dashboard, not in GitHub. Never commit `.env`, passwords, SMTP credentials, or user data.

## Important limitations before public launch
- The course library currently ships as 30 guided course tracks with 4 structured lessons each. Course lessons are starter educational material; review, expand and fact-check them before presenting them as a finished professional curriculum. Course authoring/editing from the admin UI is not included yet.
- English speaking uses browser speech-to-text where supported. The feedback evaluates the transcript's length and basic structure; it does not reliably grade accent, pronunciation, fluency, or CEFR/IELTS level. Writing feedback is heuristic, not a certified examiner's score.
- The reasoning activity is a practice quiz, not a scientifically validated IQ test. Do not label its score as a real IQ score.
- The platform does not yet include full speech audio storage, human tutor assessment, certificates, payments, advanced adaptive learning, email verification, or a complete course-authoring CMS.
- Accounts are restricted to age 13+. For minors, obtain parent/guardian permission and review applicable privacy laws. Do not collect data from children under 13. Publish a privacy policy and terms before inviting users.
- Arrange an independent security review, backups, monitoring, and SMTP deliverability checks before production use.

## Privacy and security
Passwords are stored as bcrypt hashes and are never displayed to admins. Public leaderboard data is limited to display name, avatar, points and practice status. Admin user management contains private account fields and must be protected with a strong unique admin password. Keep secrets out of source control.
