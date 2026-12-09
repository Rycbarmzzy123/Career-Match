# CareerMatch — deployed source snapshot

This repository contains the source from the invite-only release deployed by the owner, exported on 9 December 2026. Its application, configuration, and script files match the owner's 24 November deployment archive, including the ingestion fixes. The coursework submission snapshot and the unused early public-release copy were not used.

## Run and deploy

Follow [TEST_RELEASE.md](TEST_RELEASE.md) and [README.md](README.md). Copy `.env.test-release.example` to `.env` and supply your own deployment settings and test password. Never commit the filled `.env`. The Docker build downloads the pinned AI model and prepares parser/runtime assets.

Large self-hosted map archives are intentionally outside Git, as in the original source folder. Prepare the required `.pmtiles` files under `maps-data/` using [the map instructions](maps-data/README.md) before building the full map-enabled deployment. They are required runtime assets; this Git checkout alone does not include them.

Recordings, private deployment configuration, live job caches, build output, and course reports are excluded. Existing source/data and font attribution files are retained. Historical job counts and validation dates in the release documentation are not current inventory claims.
