import { defineConfig } from "vite"
import { classicEmberSupport, ember, extensions } from "@embroider/vite"
import { babel } from "@rollup/plugin-babel"
import { veneerLiterals } from "@veneer-ts/compiler/vite"

export default defineConfig({
  plugins: [veneerLiterals(), classicEmberSupport(), ember(), babel({ babelHelpers: "runtime", extensions })],
})
