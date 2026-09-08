import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'vite';
import {pruneKumoCss} from '../scripts/prune-kumo-css.mjs';

// Exercise the real minified output and module graph, including component-only
// classes and dynamic states that are absent from the initial app markup.
test('CSS pruning preserves component and interaction styles, and app CSS', async()=>{
 const css='@layer properties{:root{--color-kumo-test:red}}.used{color:red}.component{color:blue}.unused{color:green}.focus-only:focus{outline:1px solid}.dynamic[data-open]{display:block}@keyframes spin{to{opacity:0}}';
 const output=await build({configFile:false,logLevel:'silent',build:{write:false,minify:'esbuild',rollupOptions:{input:'virtual:entry'}},plugins:[{
  name:'fixture',resolveId(id){if(id.startsWith('virtual:'))return id;},load(id){
   if(id==='virtual:entry')return `import component from 'virtual:component';import css from 'virtual:styles.css?inline';document.body.className='used';document.body.textContent=component+css+'.app-dynamic { color: purple }';`;
   if(id==='virtual:component')return `export default 'component';`;
   if(id==='virtual:styles.css?inline')return css;
  },
 },pruneKumoCss()]});
 const code=output.output.find(x=>x.type==='chunk').code;
 for(const text of ['.used{','.component{',':focus','[data-open]','@keyframes spin','.app-dynamic'])assert.ok(code.includes(text),text);
 assert.ok(!code.includes('.unused{'));
});
