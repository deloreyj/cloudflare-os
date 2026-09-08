import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'vite';
import { createGadgetBuild, gadgetSizeLimit } from '../src/vite.mjs';

test('shared build executes the client and retains exported server entrypoints', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gadget-build-'));
  try {
    await mkdir(join(root, 'src/client'), {recursive:true});
    await mkdir(join(root, 'src/server'), {recursive:true});
    await writeFile(join(root, 'src/client/main.tsx'), 'document.body.textContent = "gadget works";');
    await writeFile(join(root, 'src/server/index.ts'), 'export class Gadget { greeting() { return "hello"; } }');
    const configs = createGadgetBuild({root});
    for (const [name, config] of Object.entries(configs)) {
      const result = await build({...config, logLevel:'silent', build:{...config.build, write:false}});
      const output = (Array.isArray(result) ? result[0] : result).output;
      const code = output.find(item=>item.type==='chunk').code;
      assert.match(code, name==='clientConfig' ? /gadget works/ : /export.*Gadget/s);
    }
  } finally { await rm(root, {recursive:true,force:true}); }
});

test('file size gate rejects oversized generated modules', () => {
  assert.throws(() => gadgetSizeLimit(3).generateBundle.call({error(message){throw new Error(message);}}, {}, {
    'client.js': {type:'chunk',fileName:'client.js',code:'1234'},
  }), /4 > 3 UTF-16/);
});
