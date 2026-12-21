import {mkdirSync, writeFileSync} from 'node:fs';
import {relative, resolve} from 'node:path';
import type {webpack} from 'next/dist/compiled/webpack/webpack';

type Module = {resource?: string; modules?: Iterable<Module>};
type Stats = {compilation: {modules: Iterable<Module>}};

// Opt-in build evidence only: never changes modules, chunks or renderer settings.
export function clientLicenseAudit() {
 return {apply(compiler: webpack.Compiler) {
  compiler.hooks.done.tap('VandyGenomeClientLicenseAudit', (stats: Stats) => {
   const resources = new Set<string>();
   const visit = (item: Module) => {
    if (item.resource) resources.add(relative(process.cwd(), item.resource.split('?')[0]));
    if (item.modules) for (const child of item.modules) visit(child);
   };
   for (const item of stats.compilation.modules) visit(item);
   const modules = [...resources].sort();
   const covered = modules.filter(p => /node_modules\/(?:axe-core|lightningcss(?:-[^/]+)?|@img\/sharp-libvips-[^/]+)\//.test(p));
   const directory = resolve(process.cwd(), '.next/compliance');
   mkdirSync(directory, {recursive:true});
   writeFileSync(resolve(directory, 'client-modules.json'), JSON.stringify({
    scope:'Webpack client compilation resources, including concatenated child modules; conservative inclusion, not byte-level legal clearance',
    modules, covered,
   }, null, 2)+'\n');
  });
 }};
}
