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

**Same-site domains are required:** serve the CRM at `crm.<domain>` and the API at
`api.<domain>` (set `domains` in both `.do/app.yaml` files). The API's refresh cookie is
`SameSite=Strict` and `*.ondigitalocean.app` is on the Public Suffix List, so the default
URLs log users out on every reload. See erp-api's README.

CI compares the generated client against erp-api `main`'s `openapi.json`, so API
contract changes must land in erp-api `main` first.
