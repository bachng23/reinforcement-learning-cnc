import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
export const root=fileURLToPath(new URL('../../../',import.meta.url));
export const contractDir=path.join(root,'contracts/sc-matchppo-acceptance');
export const readJson=file=>JSON.parse(readFileSync(file,'utf8').replace(/^\uFEFF/,''));
export const document=readJson(path.join(contractDir,'openapi.json'));
const ajv=new Ajv2020({strict:false,allErrors:true});addFormats(ajv);ajv.addSchema(document,'aims');
const cache=new Map();
export function validate(schema,value) {
  if(!cache.has(schema))cache.set(schema,ajv.compile({$ref:`aims#/components/schemas/${schema}`}));
  const check=cache.get(schema);
  if(!check(value))throw Error(`Contract ${schema}: ${ajv.errorsText(check.errors)}`);
  return value;
}
export function fixture(name){return readJson(path.join(contractDir,'fixtures',`${name}.json`));}
