import { defineConfig } from "vite"
import { classicEmberSupport, ember, extensions } from "@embroider/vite"
import { babel } from "@rollup/plugin-babel"

export default defineConfig({
  plugins: [classicEmberSupport(), ember(), babel({ babelHelpers: "runtime", extensions })],
})
