# CareerMatch — invite-only user-test release

Prepared on 8 November 2026 from `CareerMatch/web`, using the same code as the local prototype.

Deployment and checklist: **[TEST_RELEASE.md](TEST_RELEASE.md)**. Briefly:

- Every page, API call and file sits behind a shared test password (HTTP Basic auth). Without a valid password configuration, the site stays closed.
- Sources: Arbeitnow, 21 employer career pages, Greenhouse (49 boards) and Lever (15 boards). Ashby is off. Outside invite mode, the code loads only Arbeitnow.
- The CV and profile stay in the tester's browser. AI matching (multilingual-e5-small) runs in the tab.
- Run it with `docker compose up -d --build` (app plus Caddy for HTTPS) after filling in `.env` from `.env.test-release.example`.

Checked locally on 8 November 2026:
- production build;
- 401 without the password and 200 with it, on pages, API, model and worker files;
- 87 sources, 7,726 jobs, `public_noncommercial` mode;
- AI matching ran in the browser behind the password;
- operator details showed on the privacy page;
- the start script refused incomplete settings.

Not checked: the actual cloud host, HTTPS certificate issuance, and a first full source fetch from a server IP.
