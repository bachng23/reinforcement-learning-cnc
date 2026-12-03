import { readFile, writeFile } from "node:fs/promises";
import { compile } from "json-schema-to-typescript";
const api = JSON.parse(
  await readFile(
    new URL("../contracts/sc-matchppo/openapi.json", import.meta.url),
    "utf8",
  ),
);
const schema = JSON.parse(
  JSON.stringify({
    definitions: api.components.schemas,
    additionalProperties: false,
  }).replaceAll("#/components/schemas/", "#/definitions/"),
);
// The locked compiler targets draft-04; preserve OpenAPI 3.1 tuple semantics.
function normalize(value) {
  if (!value || typeof value !== "object") return;
  if (Array.isArray(value)) {
    value.forEach(normalize);
    return;
  }
  if (value.prefixItems) {
    value.items = value.prefixItems;
    value.additionalItems = false;
    delete value.prefixItems;
  } else if (value.type === "array") {
    delete value.minItems;
    delete value.maxItems;
  }
  Object.values(value).forEach(normalize);
}
normalize(schema);
const output = await compile(schema, "SCMatchPPOCatalog", {
  bannerComment:
    "/* Generated from AIMS SC-MatchPPO OpenAPI 1.0.0 (691f46c). Do not edit. */",
  unreachableDefinitions: true,
  maxItems: -1,
  unknownAny: true,
});
const target = new URL("../types/generated/sc-matchppo.ts", import.meta.url);
if (process.argv.includes("--check")) {
  if (
    (await readFile(target, "utf8")).replaceAll("\r\n", "\n") !==
    output.replaceAll("\r\n", "\n")
  )
    throw Error("SC-MatchPPO OpenAPI types drifted");
} else await writeFile(target, output);
