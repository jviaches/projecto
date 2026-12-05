# Flatpak packaging

Files for building Projecto as a Flatpak and publishing it on [Flathub](https://flathub.org).

| File | Purpose |
| --- | --- |
| `io.github.jviaches.Projecto.yml` | Build recipe (flatpak-builder) |
| `io.github.jviaches.Projecto.metainfo.xml` | App description shown in GNOME Software, KDE Discover and flathub.org |
| `io.github.jviaches.Projecto.desktop` | Menu entry |
| `projecto.sh` | Launcher: starts Electron through zypak so Chromium's sandbox works |
| `generated-sources.json` | Every npm package and the Electron binary, with checksums, for the offline build. Regenerate it whenever `package-lock.json` changes |

Inside a Flatpak the app does not check for updates itself (`FLATPAK_ID` is set); Flathub delivers them.

## Build and test on Linux

```sh
flatpak install flathub org.freedesktop.Platform//26.08 org.freedesktop.Sdk//26.08 \
  org.electronjs.Electron2.BaseApp//26.08 org.freedesktop.Sdk.Extension.node24//26.08
pipx install "git+https://github.com/flatpak/flatpak-builder-tools.git#subdirectory=node"

cd flatpak
flatpak-node-generator --node-sdk-extension org.freedesktop.Sdk.Extension.node24 npm ../package-lock.json -o generated-sources.json
flatpak-builder --user --install --force-clean build-dir io.github.jviaches.Projecto.yml
flatpak run io.github.jviaches.Projecto
```

Then check the metadata the way Flathub does:

```sh
flatpak run --command=flatpak-builder-lint org.flatpak.Builder manifest io.github.jviaches.Projecto.yml
flatpak run --command=flatpak-builder-lint org.flatpak.Builder appstream io.github.jviaches.Projecto.metainfo.xml
```

> If you regenerate it on **Windows**, the tool writes `\` in the `dest` and `commands` fields. Change them to `/`
> before committing, or generate it on Linux.

## Status

`generated-sources.json` exists and its helper scripts match what the recipe expects, but the recipe has **not yet
been built**: nothing here has been run on Linux. Expect to adjust the build commands in the `.yml` after the first
real build.

**`generated-sources.json` is out of date.** The PDF viewer added the `pdfjs-dist` package to `package-lock.json`
after the file was generated, so the offline build would not find it. Regenerate it with the command above (and fix the
backslashes if you generate it on Windows) before the first build.

## Submitting to Flathub

1. Build and run it locally (above) and fix whatever the linter reports.
2. Cut a release (bump `version` in `package.json`, add a `<release>` to the metainfo, tag `vX.Y.Z`).
3. In the `.yml`, replace the `type: dir` source with the release archive (`url` + `sha256`, see the comment there).
4. Fork <https://github.com/flathub/flathub>, create a branch `new-pr` from `new-pr`, add the `.yml`, `generated-sources.json`
   and any patches, and open a pull request titled `Add io.github.jviaches.Projecto`.
5. Answer the reviewers; once merged, Flathub creates `flathub/io.github.jviaches.Projecto` and invites you as maintainer.
6. Verify the app ID on Flathub by signing in with GitHub.
