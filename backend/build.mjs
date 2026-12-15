import { rm } from 'node:fs/promises'
import { build } from 'esbuild'

await rm('dist', { recursive: true, force: true })

// One folder per Lambda, because Terraform zips each folder on its own.
for (const name of ['chat', 'sync']) {
  await build({
    entryPoints: [`src/lambda-${name}.ts`],
    outfile: `dist/${name}/index.js`,
    bundle: true,
    minify: true,
    platform: 'node',
    target: 'node24',
    format: 'cjs',
    legalComments: 'none',
  })
}
