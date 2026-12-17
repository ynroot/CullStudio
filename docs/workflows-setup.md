<!--
TEMPORARY SETUP GUIDE — delete this file before merging PR #1.
It exists because the Muse GitHub App cannot write .github/workflows/*
(403, missing Workflows permission). Follow the steps below, then remove
this file in the same commit or a follow-up commit.
-->

# CullStudio — os 2 ficheiros do inspetor automático (CI)

Guia simples, para quando fizeres a review da PR #1.
Branch: `chore/hygiene-ci` · PR: https://github.com/ynroot/CullStudio/pull/1

## Primeiro tenta a permissão (1 minuto)

1. Abre https://github.com/apps/meta-muse-ai/installations/new
2. Escolhe a conta **ynroot** e confirma que **CullStudio** está selecionado.
3. Se vires **Workflows** na lista de permissões, aceita e diz-me só **“feito”** no chat GitHub Agent — eu ponho os 2 ficheiros na PR por ti.
4. Se **não** vires Workflows, não há botão para a adicionar. Usa o plano B abaixo (5 minutos, só copiar e colar).

## Plano B — adicionar tu os ficheiros no site do GitHub

### Ficheiro 1: criar `.github/workflows/ci.yml`

1. Abre o repo e muda a branch para **`chore/hygiene-ci`** (menu da branch, canto superior esquerdo da lista de ficheiros).
2. Clica **Add file → Create new file**.
3. No nome escreve exatamente: `.github/workflows/ci.yml`
4. Cola o conteúdo abaixo, depois **Commit changes** (direto na branch `chore/hygiene-ci`).

```yaml
name: CI

on:
  push:
    branches: [main]
  pull_request:

permissions:
  contents: read

concurrency:
  group: ci-${{ github.ref }}
  cancel-in-progress: true

jobs:
  frontend:
    name: Frontend and Electron build
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: npm
          cache-dependency-path: |
            package-lock.json
            frontend/package-lock.json
      - run: npm ci
      - run: npm ci --prefix frontend
      - run: npm run build

  backend:
    name: Backend tests
    runs-on: ubuntu-latest
    env:
      CULLSTUDIO_OFFLINE: "1"
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-python@v5
        with:
          python-version: "3.12"
          cache: pip
          cache-dependency-path: |
            backend/requirements.txt
            backend/requirements-dev.txt
      - run: python -m pip install --upgrade pip
      - run: python -m pip install -r backend/requirements-dev.txt
      - name: Run backend tests
        working-directory: backend
        run: python -m pytest -q
```

### Ficheiro 2: substituir `.github/workflows/release.yml`

1. Na mesma branch `chore/hygiene-ci`, abre `.github/workflows/release.yml`.
2. Clica no lápis ✏️ (Edit).
3. Seleciona tudo (Cmd+A), apaga e cola o conteúdo abaixo.
4. **Commit changes** na mesma branch.

O que muda aqui: permissões mínimas (só o job final pode publicar), a tag tem de coincidir com a versão do `package.json`, e repetir uma release já não falha.

```yaml
name: Build and publish desktop releases

on:
  push:
    tags:
      - "v*"

permissions:
  contents: read

jobs:
  build:
    strategy:
      fail-fast: false
      matrix:
        include:
          - os: macos-latest
            platform: macOS
          - os: windows-latest
            platform: Windows
          - os: ubuntu-22.04
            platform: Linux
    runs-on: ${{ matrix.os }}
    steps:
      - uses: actions/checkout@v4
      - name: Verify tag matches package.json version
        shell: bash
        run: |
          version="$(node -p "require('./package.json').version")"
          if [ "$GITHUB_REF_NAME" != "v$version" ]; then
            echo "Tag $GITHUB_REF_NAME does not match package.json version v$version"
            exit 1
          fi
      - uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: npm
      - uses: actions/setup-python@v5
        with:
          python-version: "3.12"
      - run: npm ci
      - run: npm ci --prefix frontend
      - if: runner.os == 'Linux'
        run: sudo apt-get update && sudo apt-get install -y libfuse2
      - run: python -m pip install -r backend/requirements.txt -r backend/requirements-build.txt
      - run: python backend/build_release.py
      - run: npm run build
      - run: npx electron-builder --publish never
      - uses: actions/upload-artifact@v4
        with:
          name: release-${{ matrix.platform }}
          path: release/*
          if-no-files-found: error

  publish:
    needs: build
    runs-on: ubuntu-latest
    permissions:
      contents: write
    steps:
      - uses: actions/checkout@v4
      - uses: actions/download-artifact@v4
        with:
          path: release
          merge-multiple: true
      - name: Publish GitHub release
        env:
          GH_TOKEN: ${{ github.token }}
        run: |
          mapfile -d '' -t assets < <(
            find release -maxdepth 1 -type f \
              \( -name '*.dmg' -o -name '*.zip' -o -name '*.exe' -o -name '*.AppImage' -o -name '*.deb' \) \
              -print0
          )
          if ((${#assets[@]} == 0)); then
            echo "No installer files were downloaded."
            exit 1
          fi
          if gh release view "$GITHUB_REF_NAME" >/dev/null 2>&1; then
            gh release upload "$GITHUB_REF_NAME" "${assets[@]}" --clobber
          else
            gh release create "$GITHUB_REF_NAME" "${assets[@]}" --generate-notes
          fi
```

## Depois

Volta à PR #1: o separador **Checks** deve mostrar o CI a correr (build do frontend/Electron + testes do backend). Se algum check ficar vermelho, manda-me o nome do check e eu trato disso — não precisas de perceber o erro.
