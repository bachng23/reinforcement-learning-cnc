// Pin public M0 artifacts. Never copy private research sources/checkpoints/traces.
import {execFileSync} from 'node:child_process';
import {mkdirSync, writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const sha = '2b6d8b7c59490e5379340d1ae149b99e5cad2c33';
const directory = 'contracts/sc-matchppo-acceptance';
mkdirSync(directory, {recursive:true});
const files = {
  'openapi.json':'backend/docs/sc-matchppo.openapi.json',
  'producer-examples.json':'backend/docs/sc-matchppo-examples.json',
  'producer-fixture.cjs':'backend/tests/helpers/sc-matchppo-fixture.js',
  'producer-public.cjs':'backend/src/research/sc-matchppo-public.js',
};
const provenance = {baseSha:'f8ebf7cbbd78d31b944b168b4a37174893f68489', producerSha:sha,
  evidence:'SYNTHETIC_CONTRACT_ONLY_NOT_RUNTIME_OR_STAGING_ACCEPTANCE', files:{}};
for(const [target,source] of Object.entries(files)) {
  const bytes=execFileSync('git',['show',`${sha}:${source}`]);
  writeFileSync(`${directory}/${target}`,bytes);
  provenance.files[target]={source,sha256:createHash('sha256').update(bytes).digest('hex')};
}
writeFileSync(`${directory}/provenance.json`, JSON.stringify(provenance,null,2)+'\n');
