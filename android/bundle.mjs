import { build } from "esbuild";
import { copyFile, mkdir, rm } from "node:fs/promises";
import { chdir } from "node:process";
import { fileURLToPath } from "node:url";
chdir(fileURLToPath(new URL(".", import.meta.url)));
const outdir = "app/build/ui";
await rm(outdir, { force: true, recursive: true });
await mkdir(outdir, { recursive: true });
await build({
  absWorkingDir: process.cwd(),
  entryPoints: ["ui/app.tsx"],
  outdir,
  bundle: true,
  minify: true,
  legalComments: "eof",
  target: "chrome96",
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"' },
  loader: { ".woff2": "file" },
});
await copyFile("ui/index.html", outdir + "/index.html");
await copyFile(
  "app/src/main/res/drawable-nodpi/kitten.png",
  outdir + "/kitten.png",
);
await copyFile(
  "node_modules/@fontsource-variable/onest/LICENSE",
  outdir + "/Onest.txt",
);
await copyFile("node_modules/lucide-react/LICENSE", outdir + "/Lucide.txt");
