# Installation on Linux

NURBS Studio works offline and needs no account. The installers are on the page of releases:

<https://github.com/asrivastava-curatorial-ws/nurbs-studio/releases>

| For | File |
|---|---|
| Debian 12 and later, Ubuntu 22.04 and later, Linux Mint, Zorin, Pop!_OS | `NURBS-Studio_1.0.0_amd64.deb` |
| Fedora 38 and later, openSUSE | `NURBS-Studio-1.0.0-1.x86_64.rpm` |
| Others | `NURBS-Studio_1.0.0_amd64.AppImage` |

All three are large because the render engine, Blender’s Cycles, is packed inside; unpacked they take about a gigabyte.

## Debian and Ubuntu

```bash
cd ~/Downloads
wget https://github.com/asrivastava-curatorial-ws/nurbs-studio/releases/download/v1.0.0/NURBS-Studio_1.0.0_amd64.deb
sudo apt install ./NURBS-Studio_1.0.0_amd64.deb
```

`apt` brings what is missing with it (the system’s web view, WebKitGTK). NURBS Studio is then in the menu under **Graphics**, and `nurbs-studio` starts it from a terminal.

## Fedora and openSUSE

```bash
sudo dnf install ./NURBS-Studio-1.0.0-1.x86_64.rpm      # Fedora
sudo zypper install ./NURBS-Studio-1.0.0-1.x86_64.rpm   # openSUSE
```

## The AppImage

```bash
chmod +x NURBS-Studio_1.0.0_amd64.AppImage
./NURBS-Studio_1.0.0_amd64.AppImage
```

It runs as it is, with nothing to install, and has the render engine inside like the others.

Where it says that FUSE is missing, install `libfuse2` (Ubuntu 24.04: `libfuse2t64`). Without FUSE it can still be started with `--appimage-extract-and-run`, but then it unpacks about a gigabyte at every start.

## Checking the download

```bash
wget https://github.com/asrivastava-curatorial-ws/nurbs-studio/releases/download/v1.0.0/SHA256SUMS
sha256sum -c --ignore-missing SHA256SUMS
```

## Newer versions, and taking it away

A newer version is installed over the old one. Your settings and plugins stay; they are in `~/.local/share/app.nurbsstudio.desktop`. Models are wherever you saved them.

```bash
sudo apt remove nurbs-studio        # or: sudo dnf remove nurbs-studio
```

## Building it yourself

This needs Node.js 20.19 or later, pnpm, Rust 1.90 or later and the WebKitGTK development files.

```bash
sudo apt install libwebkit2gtk-4.1-dev libxdo-dev libssl-dev librsvg2-dev build-essential curl
git clone https://github.com/asrivastava-curatorial-ws/nurbs-studio.git
cd nurbs-studio
corepack enable && pnpm install
pnpm cycles                          # fetches the render engine (about 350 MB); may be left out
pnpm tauri build --bundles deb
```

Without `pnpm cycles` everything works but ray tracing, which then uses a Blender installed on the computer if there is one.
