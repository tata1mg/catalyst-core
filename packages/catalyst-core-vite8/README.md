# catalyst-core-vite8

Opt-in Vite 8 (Rolldown + Oxc) toolchain for `catalyst-core`.

By default `catalyst build`, `catalyst start` and `catalyst serve` run on the
Vite 6 toolchain that `catalyst-core` depends on. To run an app on Vite 8
instead, install this package as a regular dependency, so it is present
wherever the app is built:

```bash
npm install catalyst-core-vite8
```

Then add `--vite8` to the build and start scripts:

```bash
npx catalyst build --vite8
```

```bash
npx catalyst start --vite8
```

`CATALYST_VITE=8` in the environment does the same as `--vite8`. Without the
flag, nothing changes, even with this package installed. To go back to Vite 6,
remove the flag.

`catalyst serve` runs a finished build and does not need the flag. Leave it off
so the production server does not need this package. With `--vite8` it loads
the app's server files through Oxc instead of esbuild, and this package must
then be installed where the server runs.
