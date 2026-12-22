import {z} from 'zod';
import {ServiceError} from './client.js';

// Inspect only the declarative subset published for campaign.create. Never
// execute remote regexes, resolve external references or echo supplied values.
type Node = Record<string, unknown>;
function object(value: unknown): value is Node {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function fail(path: string, hint: string): never {
  throw new ServiceError(400,'PROPOSAL_PREFLIGHT_FAILED',path+': '+hint+' No proposal was sent.');
}
function keyPath(parent: string, key: string) {
  return /^[a-zA-Z][a-zA-Z0-9_]{0,63}$/.test(key) ? parent+'.'+key : parent;
}
function badCatalog(): never {
  throw new ServiceError(502,'INVALID_ACTION_CATALOG','Refresh ppc_amazon_catalog. No proposal was sent.');
}

function visit(value: unknown, node: unknown, path: string, depth: number): void {
  if (!object(node) || depth > 12) badCatalog();
  if (Array.isArray(node.anyOf)) {
    // Monetary input is the only union. Select the matching shape without
    // evaluating catalog code or trying an unbounded set of alternatives.
    const branch = node.anyOf.find(n=>object(n) && n.type===typeof value) ??
      node.anyOf.find(n=>object(n) && Array.isArray(n.anyOf));
    if (!branch) fail(path,'Check the value type in ppc_amazon_catalog.');
    return visit(value,branch,path,depth+1);
  }
  if (node.type==='object') {
    if (!object(value)) fail(path,'Supply an object.');
    const props = object(node.properties) ? node.properties : {};
    for (const [key,child] of Object.entries(value)) {
      if (Object.hasOwn(props,key)) visit(child,props[key],keyPath(path,key),depth+1);
      else if (object(node.additionalProperties)) visit(child,node.additionalProperties,path,depth+1);
      else fail(keyPath(path,key),'Unsupported campaign parameter. Check ppc_amazon_catalog.');
    }
    if (Array.isArray(node.required)) for (const key of node.required) {
      if (typeof key !== 'string') badCatalog();
      if (!Object.hasOwn(value,key)) fail(keyPath(path,key),'Supply this required parameter.');
    }
    return;
  }
  if (node.type==='array') {
    if (!Array.isArray(value) || (typeof node.minItems==='number' && value.length<node.minItems))
      fail(path,'Supply a valid list.');
    value.forEach((child,i)=>visit(child,node.items,path+'.'+i,depth+1));
    return;
  }
  if (node.format==='date' && !z.iso.date().safeParse(value).success)
    fail(path,'Use a valid calendar date in YYYY-MM-DD format.');
  if ((node.type==='integer' ? !Number.isInteger(value) : typeof value!==node.type) ||
      (Object.hasOwn(node,'const') && value!==node.const) ||
      (Array.isArray(node.enum) && !node.enum.includes(value)) ||
      (typeof value==='number' && (!Number.isFinite(value) ||
        (typeof node.minimum==='number' && value<node.minimum) ||
        (typeof node.maximum==='number' && value>node.maximum))) ||
      (typeof value==='string' && ((typeof node.minLength==='number' && value.trim().length<node.minLength) ||
        (typeof node.maxLength==='number' && value.length>node.maxLength)))) {
    fail(path,'Check the allowed type, range and values in ppc_amazon_catalog.');
  }
}

export function checkCampaignParameters(params: Node, schema: Node, prefix: string): void {
  if (schema.type!=='object' || !object(schema.properties) || schema.additionalProperties!==false) badCatalog();
  visit(params,schema,prefix,0);
  if (typeof params.startDate==='string' && typeof params.endDate==='string' && params.endDate<params.startDate)
    fail(prefix+'.endDate','Use an end date on or after the start date.');
}
