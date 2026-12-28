# Installation on Windows and macOS

## Windows 10 and 11

1. Open <https://github.com/asrivastava-curatorial-ws/nurbs-studio/releases> and download `NURBS-Studio_1.0.0_x64-setup.exe`. Or, in PowerShell:

   ```powershell
   cd $HOME\Downloads
   curl.exe -LO https://github.com/asrivastava-curatorial-ws/nurbs-studio/releases/download/v1.0.0/NURBS-Studio_1.0.0_x64-setup.exe
   ```

2. Start it. Windows may say that it protected your computer, because the installer is not signed with a certificate that has to be bought. Choose **More info**, then **Run anyway**. To be sure of the file first, compare its sum with the one in `SHA256SUMS`:

   ```powershell
   Get-FileHash .\NURBS-Studio_1.0.0_x64-setup.exe
   ```

3. Follow the installer. It installs for you alone and needs no administrator. If the computer has no WebView2 (Windows 11 has it), the installer fetches it; that is the only moment the network is needed.

NURBS Studio is then in the Start menu. The program for the terminal is `nurbs-studio.exe` in `%LOCALAPPDATA%\NURBS Studio`.

It is taken away under **Settings > Apps**. Settings and plugins stay in `%LOCALAPPDATA%\app.nurbsstudio.desktop` until you delete that folder.

## macOS

For Macs with Apple’s own chips (M1 and later) there is `NURBS-Studio_1.0.0_aarch64.dmg`. Open it and drag NURBS Studio to **Applications**. It is not signed with an Apple certificate, so macOS refuses it the first time; allow it with

```bash
xattr -dr com.apple.quarantine "/Applications/NURBS Studio.app"
```

## What has been tried

The program is developed and tested on Linux. The same code is built for Windows and macOS by GitHub’s machines, where its tests without a window run, but the finished windows on those two have not been tried by hand. If something does not work there, please say so on the [issues page](https://github.com/asrivastava-curatorial-ws/nurbs-studio/issues).
