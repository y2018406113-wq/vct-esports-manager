import { createSeededRng } from '../engine/SeededRng';

/** Dedicated stream so existing potential and skill distributions keep their draw order. */
export function generationalPotential(key:string):number|undefined {
  const rng=createSeededRng('generation-prodigy/v432/'+key);
  return rng()<.015 ? 96+Math.floor(rng()*4) : undefined;
}
