# React + TypeScript + Vite

This template provides a minimal setup to get React working in Vite with HMR and some ESLint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is enabled on this template. See [this documentation](https://react.dev/learn/react-compiler) for more information.

Note: This will impact Vite dev & build performances.
You can also try [the experimental native React Compiler support in plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react/README.md#rust-react-compiler) by using `compiler: true` in the plugin options instead of using the Babel plugin.

## Expanding the ESLint configuration

If you are developing a production application, we recommend updating the configuration to enable type-aware lint rules:

```js
export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      // Other configs...

      // Remove tseslint.configs.recommended and replace with this
      tseslint.configs.recommendedTypeChecked,
      // Alternatively, use this for stricter rules
      tseslint.configs.strictTypeChecked,
      // Optionally, add this for stylistic rules
      tseslint.configs.stylisticTypeChecked,

      // Other configs...
    ],
    languageOptions: {
      parserOptions: {
        project: ['./tsconfig.node.json', './tsconfig.app.json'],
        tsconfigRootDir: import.meta.dirname,
      },
      // other options...
    },
  },
])

```

You can also install [eslint-plugin-react-x](https://npmx.dev/package/eslint-plugin-react-x) and [eslint-plugin-react-dom](https://npmx.dev/package/eslint-plugin-react-dom) for React-specific lint rules:

```js
// eslint.config.js
import reactX from 'eslint-plugin-react-x'
import reactDom from 'eslint-plugin-react-dom'

export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      // Other configs...
      // Enable lint rules for React
      reactX.configs['recommended-typescript'],
      // Enable lint rules for React DOM
      reactDom.configs.recommended,
    ],
    languageOptions: {
      parserOptions: {
        project: ['./tsconfig.node.json', './tsconfig.app.json'],
        tsconfigRootDir: import.meta.dirname,
      },
      // other options...
    },
  },
])

```

## Services locaux (PostgreSQL + Redis)

PostgreSQL et Redis tournent en local via Docker Compose (`docker-compose.yml`).

### Demarrage

```bash
cp .env.example .env   # une seule fois, puis ajuster si besoin
npm run db:up          # docker compose up -d
```

Docker Desktop doit etre lance. Les services exposent :

| Service    | Image             | Port hote (defaut) | Port dans le conteneur |
| ---------- | ----------------- | ------------------ | ---------------------- |
| PostgreSQL | postgres:18-alpine | `5432`            | `5432`                 |
| Redis      | redis:8-alpine     | `6379`            | `6379`                 |

Les ports, le nom de base, l'utilisateur et le mot de passe viennent de `.env`
(voir `.env.example`). Si un port est deja occupe sur la machine, il suffit de
changer `POSTGRES_PORT` / `REDIS_PORT` dans `.env` — aucune modification du
`docker-compose.yml` n'est necessaire.

### Commandes utiles

### Commandes utiles

```bash
npm run api:start   # API sur http://localhost:3001/api/v1
npm run api:dev     # idem, avec rechargement
npm run api:check   # 51 controles de bout en bout sur l API

npm run db:up        # demarrer les services et attendre qu'ils soient prets
npm run db:down      # arreter (les donnees sont conservees)
npm run db:logs      # suivre les logs des deux services
npm run db:psql      # console psql dans le conteneur
npm run db:redis     # redis-cli dans le conteneur

npm run db:migrate   # creer/appliquer une migration depuis schema.prisma
npm run db:deploy    # appliquer les migrations existantes (CI, autre poste)
npm run db:seed      # referentiels Kashvi : sites, comptes, saisons...
npm run db:load      # catalogue et stock d'ouverture, depuis le fichier client
npm run db:check     # verifier le grand livre (transaction annulee)
npm run db:studio    # explorer la base dans le navigateur
npm run db:reset     # TOUT effacer, remigrer, re-semer, recharger
```

### Premiere installation

```bash
cp .env.example .env
npm install
npm run db:up
npm run db:deploy
npm run db:seed
npm run db:load
```

### Donnees

- Les donnees sont persistees dans les volumes Docker `stockroom_postgres-data`
  et `stockroom_redis-data` : un `db:down` ou un redemarrage de la machine ne
  les perd pas. Seul `db:reset` les efface.
- Le schema est cree par **Prisma Migrate**, pas par un script d'init Docker.
- Redis est lance avec `--appendonly yes` (persistance sur disque).

## Le projet

Systeme de controle de stock pour **Kashvi Apparel Retail** (Indore), d'apres le
BRD `LV/DEL/BRD/2026-115 v1.0` (`docs/Kashvi-BRD-v1.0.pdf`). Sept sites : cinq
magasins a Indore, le magasin d'usine de Dewas Naka, l'entrepot de Palda.

Etat de la base apres `db:seed` + `db:load` :

| | |
| - | - |
| Styles | 1 144 |
| Style-couleurs | 2 386 |
| SKU (style x couleur x taille) | 4 798 |
| Pieces en stock | 132 005 sur 7 sites |
| Ecritures au grand livre | 25 615 |

### Documentation

- [`docs/api.md`](docs/api.md) — l API des mouvements de stock : adresses,
  roles, regles refusees
- [`docs/modele-donnees.md`](docs/modele-donnees.md) — le modele : styles,
  couleurs, tailles, sites, utilisateurs, documents de travail
- [`docs/grand-livre.md`](docs/grand-livre.md) — le journal de stock en ajout
  seul, le stock jamais negatif, le calcul du stock
- [`docs/chargement-donnees.md`](docs/chargement-donnees.md) — le fichier
  client, les regles de nettoyage, le rapport ligne par ligne
- [`docs/journal-decisions.md`](docs/journal-decisions.md) — decisions prises et
  questions en attente chez le client
- [`docs/equipe-phase-1.md`](docs/equipe-phase-1.md) — roles et repartition des
  modules

Le schema vit dans [`prisma/schema.prisma`](prisma/schema.prisma) : c'est la
source de verite. Ce que Prisma ne sait pas exprimer (journal en ajout seul,
stock jamais negatif, vues de calcul) est ecrit en SQL dans les migrations.
Depuis Prisma 7, l'URL de connexion est dans
[`prisma.config.ts`](prisma.config.ts), qui lit `DATABASE_URL` du `.env`.
