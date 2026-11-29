# erp-crm

CRM frontend for the IT-hardware ERP.

## CI

`.github/workflows/ci.yml` installs, regenerates the API client from erp-api's
`openapi.json` (failing if `src/api` changes), then lints, tests and builds.

- Set the repository **variable** `ERP_API_REPO` (e.g. `owner/erp-api`).
- If the erp-api repo is private, add a repository **secret** `API_REPO_TOKEN`
  (a PAT with read access to it).

## Deploy (owner)

Edit `repo: OWNER/erp-crm` and `VITE_API_BASE_URL` in `.do/app.yaml`, then
`doctl apps create --spec .do/app.yaml`. Staging deploys from `main`; create a
second app for production from tag `v*`.
