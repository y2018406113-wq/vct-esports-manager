export const ascentReference: Readonly<Record<string, readonly [number, number, number]>>;
export function projectAscentCallout(point: readonly [number, number, number], space?: number): { x: number; y: number };
export function ascentHeight(x: number,z: number): number;
export const ascentDistricts: readonly string[];
export const ascentProps: Readonly<Record<string,string>>;

export const ascentIslandOutline: readonly (readonly [number, number])[];
