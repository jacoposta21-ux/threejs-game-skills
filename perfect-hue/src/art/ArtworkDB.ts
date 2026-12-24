import data from '../data/artworks.json';
import type { ArtworkDB, ArtworkDef } from './ArtworkTypes';
import { PIGMENT_COUNT } from '../colors/Pigments';

export const DB = data as unknown as ArtworkDB;
export const ARTWORKS: readonly ArtworkDef[] = [...DB.artworks].sort((a, b) => a.order - b.order);
export const HALLS: readonly string[] = DB.halls;

const byId = new Map(ARTWORKS.map((a) => [a.id, a]));
export function artworkById(id: string): ArtworkDef | undefined {
  return byId.get(id);
}

/** Asset URLs are relative to the page so the build works from any folder (CrazyGames, file://). */
export function artUrl(a: ArtworkDef, file: 'image.webp' | 'thumb.webp' | 'labels.png'): string {
  return `${import.meta.env.BASE_URL}art/${a.id}/${file}`;
}

export function recipeUnits(recipe: Record<string, number>): number[] {
  const u = new Array(PIGMENT_COUNT).fill(0);
  for (const [k, v] of Object.entries(recipe)) u[+k] = v;
  return u;
}
