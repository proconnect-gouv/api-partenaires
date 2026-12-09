# api-partenaires

🤝 ProConnect OIDC Providers

API permettant aux fournisseurs OIDC proches de ProConnect de modifier une partie limitée de leur configuration de production.

## Développement

```sh
bun install
bun run dev
```

## Configuration

| Variable                                  | Défaut                               | Description                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ----------------------------------------- | ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PORT`                                    | `3000`                               | Port d'écoute                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `MONGODB_URI`                             | `mongodb://127.0.0.1:27017/partners` | Connexion MongoDB (collections `provider` et `client`)                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `OIDC_PROVIDERS_CONFIG`                   | `oidc_providers.yaml`                | Fichier YAML des uid éditables et attached_email_domains permis                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `OIDC_PROVIDERS_API_SECRET`               | _(requis)_                           | Secret partagé HMAC pour `/api/oidc_providers/*`                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `PROCONNECT_ISSUER`                       | _(requis)_                           | Issuer de la fédération ProConnect en `https` (ex. `https://fca.integ01.dev-agentconnect.fr/api/v2`), sans identifiants, requête ni fragment ; ses métadonnées (`/.well-known/openid-configuration`, lues à la première requête par jeton) donnent les URL d'introspection et de userinfo, appelées sans suivre de redirection                                                                                                                                                                |
| `PROCONNECT_ALLOW_HTTP_ISSUER`            | `false`                              | `true` accepte un `PROCONNECT_ISSUER` en `http` (exemples locaux uniquement : le secret et les jetons circulent alors en clair)                                                                                                                                                                                                                                                                                                                                                               |
| `PROCONNECT_CLIENT_ID`                    | _(requis)_                           | `client_id` d'api-partenaires dans la fédération (authentification `client_secret_post` à l'introspection)                                                                                                                                                                                                                                                                                                                                                                                    |
| `PROCONNECT_CLIENT_SECRET`                | _(requis)_                           | `client_secret` correspondant                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `PROCONNECT_ALLOWED_CLIENT_IDS`           | _(requis)_                           | `client_id` des FS autorisés (dont l'Espace Partenaires), séparés par des virgules : seuls les jetons émis pour l'un d'eux sont acceptés                                                                                                                                                                                                                                                                                                                                                      |
| `CLIENT_SECRET_CIPHER_PASS`               | _(requis)_                           | Clé AES-256-GCM (32 octets) pour chiffrer `client_secret`                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `MAX_TIMESTAMP_DIFF`                      | `300`                                | Fenêtre de validité (secondes, entier de 1 à 3600) de `X-Timestamp` ; hors bornes, le service refuse de démarrer                                                                                                                                                                                                                                                                                                                                                                              |
| `RATE_LIMIT_PER_MINUTE`                   | `60`                                 | Requêtes signées par minute et par secret (sinon `429`)                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `RATE_LIMIT_PER_MINUTE_PER_OIDC_PROVIDER` | `10`                                 | Requêtes par minute et par fournisseur `/api/oidc_providers/:uid/*` (sinon `429`)                                                                                                                                                                                                                                                                                                                                                                                                             |
| `RATE_LIMIT_PER_MINUTE_PER_USER`          | `10`                                 | Requêtes par minute et par personne (`sub` ProConnect) authentifiée par jeton sur `/api/oidc_clients*` (sinon `429`)                                                                                                                                                                                                                                                                                                                                                                          |
| `LOG_LEVEL`                               | `info`                               | `debug`, `info` ou `error` ; `info` trace l'activation du jeton ProConnect au démarrage et la découverte de la fédération ; `debug` ajoute le corps des réponses en erreur, la raison des `401`/`429`, chaque appel à la fédération ProConnect (avant l'envoi, puis sa durée et en cas d'échec l'erreur OAuth renvoyée), le résultat de l'introspection (`active`, `client_id`, `token_type`), la personne acceptée par jeton, le verdict DNS par domaine et l'erreur d'un `/readyz` en `503` |

L'accès à `/api/oidc_clients*` et `/api/me` s'authentifie uniquement par le jeton d'accès ProConnect de la personne. `/api/oidc_providers/*` reste authentifié par signature HMAC-SHA256 (`X-Signature` / `X-Timestamp`), migrée depuis `pcdbapi`, avec le secret `OIDC_PROVIDERS_API_SECRET`.

Les quatre variables `PROCONNECT_*` sont requises : sans l'une d'elles, le service refuse de démarrer. Toute personne dont le jeton est émis pour un client de `PROCONNECT_ALLOWED_CLIENT_IDS` peut créer des clients OIDC dans la collection `client` de l'environnement.

Avec `Authorization: Bearer <access_token>`, api-partenaires interroge la fédération avec [`openid-client`](https://github.com/panva/openid-client) : il introspecte le jeton (actif, émis pour un client de `PROCONNECT_ALLOWED_CLIENT_IDS`, de type `Bearer`, avec un `sub`), puis lit l'email sur userinfo (JSON, ou JWT signé adressé à ce même client dont la signature n'est pas vérifiée ; un userinfo chiffré n'est pas pris en charge ; son `sub` doit être celui de l'introspection) et agit pour cet email. `?email=` et les en-têtes de signature sont ignorés. Requête sans `Authorization` : `401` avec `WWW-Authenticate: Bearer`. Jeton refusé (y compris un `401` ou `403` de userinfo) ou en-tête mal formé : `401` avec `WWW-Authenticate`. Fédération injoignable, en erreur ou au-delà de 5 s par appel : `503`.

Les emails (email du jeton, `collaborators` du corps) sont lus sans espaces autour et en minuscules ; un `collaborators` qui n'est pas un email répond `422`.

Les jetons inconnus partagent la limite globale `RATE_LIMIT_PER_MINUTE` avant toute introspection : un flot de faux jetons peut épuiser cette limite pour tous. Les journaux `oidc_client.created|updated|deleted` indiquent la personne (`by`), le `client_id` et le `sub` du jeton.

```yaml
# oidc_providers.yaml
oidc_providers:
  - uid: "71144ab3-ee1a-4401-b7b3-79b44f7daeeb"
    allowed_attached_email_domains:
      - moncomptepro.fr
      - polyfi.fr
```

## Routes

| Route                                                            | Auth                                              | Description                                                                                                                                                                                                                                                              |
| ---------------------------------------------------------------- | ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /livez`                                                     | _(aucune)_                                        | Sonde de vie                                                                                                                                                                                                                                                             |
| `GET /readyz`                                                    | _(aucune)_                                        | Sonde de disponibilité (ping mongo)                                                                                                                                                                                                                                      |
| `GET /api/oidc_providers/:uid/configuration`                     | `OIDC_PROVIDERS_API_SECRET`                       | Lecture de la configuration                                                                                                                                                                                                                                              |
| `PATCH /api/oidc_providers/:uid/configuration`                   | `OIDC_PROVIDERS_API_SECRET`                       | **Dépréciée, retirée après le 17 janvier 2027** (en-têtes `Deprecation` et `Sunset`) : remplace toute la liste des attached_email_domains (`{ attached_email_domains: [] }`), les nouveaux domaines (1000 max par appel) doivent résoudre via `dns.google` (MX, sinon A) |
| `GET /api/oidc_providers/:uid/attached_email_domains`            | `OIDC_PROVIDERS_API_SECRET`                       | Liste des attached_email_domains (`[{ domain }]`)                                                                                                                                                                                                                        |
| `GET /api/oidc_providers/:uid/attached_email_domains/:domain`    | `OIDC_PROVIDERS_API_SECRET`                       | Lecture d'un domaine rattaché (`404` s'il ne l'est pas)                                                                                                                                                                                                                  |
| `PUT /api/oidc_providers/:uid/attached_email_domains/:domain`    | `OIDC_PROVIDERS_API_SECRET`                       | Rattache un domaine : `201` s'il est nouveau (autorisé, libre et résolvant via `dns.google`), `204` s'il l'était déjà                                                                                                                                                    |
| `DELETE /api/oidc_providers/:uid/attached_email_domains/:domain` | `OIDC_PROVIDERS_API_SECRET`                       | Détache un domaine (`204`, `404` s'il n'était pas rattaché)                                                                                                                                                                                                              |
| `GET /api/me`                                                    | `Authorization: Bearer <access_token>` ProConnect | Vérifie que la personne est connectée : `200` avec `{ email }`, sinon `401`. Limites de débit distinctes de `/api/oidc_clients`                                                                                                                                          |
| `GET /api/oidc_clients`                                          | `Authorization: Bearer <access_token>` ProConnect | Liste les clients OIDC de la personne                                                                                                                                                                                                                                    |
| `POST /api/oidc_clients`                                         | `Authorization: Bearer <access_token>` ProConnect | Crée un client OIDC                                                                                                                                                                                                                                                      |
| `GET /api/oidc_clients/:id`                                      | `Authorization: Bearer <access_token>` ProConnect | Lecture d'un client OIDC                                                                                                                                                                                                                                                 |
| `PATCH /api/oidc_clients/:id`                                    | `Authorization: Bearer <access_token>` ProConnect | Mise à jour partielle d'un client OIDC                                                                                                                                                                                                                                   |
| `DELETE /api/oidc_clients/:id`                                   | `Authorization: Bearer <access_token>` ProConnect | Suppression d'un client OIDC                                                                                                                                                                                                                                             |

## Scripts

| Script                                    | Description                                                                        |
| ----------------------------------------- | ---------------------------------------------------------------------------------- |
| `bun run dev`                             | Serveur local (hot reload)                                                         |
| `bun test src`                            | Tests unitaires                                                                    |
| `bun run typecheck`                       | Vérification TypeScript                                                            |
| `bun run format:check`                    | Vérification du formatage                                                          |
| `bun run explain:domain <domaine\|email>` | Explique pourquoi un domaine est accepté ou refusé (liste, DILA, RPNT, fiche, nom) |

## Tests d'intégration

Chaque dossier de `examples/` est un scénario docker compose exécuté en CI contre l'image construite. Ses services étendent (`extends`) ceux de `examples/compose.yaml`, seul fichier où figurent les images tierces :

```sh
cd examples/edit_provider_attached_email_domains
bun test integration.test.ts
```

`examples/oidc_clients` authentifie chaque requête par un jeton d'accès ProConnect. La fédération y est simulée par `examples/mock_proconnect.ts` (service `proconnect` de `examples/compose.yaml`), qui reproduit les réponses observées sur l'intégration (`fca.integ01.dev-agentconnect.fr`) : introspection en `client_secret_post`, userinfo en JSON ou en JWT signé, révocation. Les tests y obtiennent leurs jetons par `POST /test/access_tokens`, sans navigateur ni accès réseau extérieur.

## Docker

L'image embarque le contenu de `config/` dans `/etc/proconnect-gouv/api-partenaires/config` — dont les configurations de l'ANCT par environnement, `/etc/proconnect-gouv/api-partenaires/config/anct/oidc_providers.sandbox.yaml` et `oidc_providers.production.yaml`. Pointer `OIDC_PROVIDERS_CONFIG` vers le chemin correspondant à l'environnement pour l'utiliser sans montage de volume.

```sh
docker build -t api-partenaires .
docker run -p 3000:3000 \
  -e MONGODB_URI=mongodb://host.docker.internal:27017/partners \
  -e OIDC_PROVIDERS_CONFIG=/etc/proconnect-gouv/api-partenaires/config/anct/oidc_providers.sandbox.yaml \
  -e OIDC_PROVIDERS_API_SECRET=your-oidc-providers-secret \
  -e PROCONNECT_ISSUER=https://fca.integ01.dev-agentconnect.fr/api/v2 \
  -e PROCONNECT_CLIENT_ID=your-api-partenaires-client-id \
  -e PROCONNECT_CLIENT_SECRET=your-api-partenaires-client-secret \
  -e PROCONNECT_ALLOWED_CLIENT_IDS=your-espace-partenaires-client-id \
  -e CLIENT_SECRET_CIPHER_PASS="$(printf '0%.0s' {1..32})" \
  api-partenaires
```
