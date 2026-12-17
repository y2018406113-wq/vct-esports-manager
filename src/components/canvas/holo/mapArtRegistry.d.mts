export interface MiniatureArt {
  heightAt?: (x: number,z: number)=>number;
  base?: {color?:string;depth?:number;capY?:number|null;outline?:readonly (readonly [number,number])[]};
  ground?: (...args:any[])=>void;
  lot?: (...args:any[])=>boolean|void;
  scenery?: (...args:any[])=>void;
  sun?: { color?:string;intensity?:number;sky?:string;ambient?:number;ground?:string };
  sitePaint?: Partial<Record<'A'|'B'|'C',string>>;
}
export const mapArt: Readonly<Record<string, MiniatureArt>>;
