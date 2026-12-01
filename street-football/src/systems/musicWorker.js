// Renders a court's music loop and city sounds off the main thread.
import { createRng } from '../core/rng.js';
import { venueMusic, venueSounds } from './VenueMusic.js';

self.onmessage = ({ data: { id, seed } }) => {
  const rng = createRng(seed);
  const music = venueMusic(id, rng);
  const sounds = venueSounds(id, rng);
  self.postMessage({ id, music, sounds }, [music.buffer, ...sounds.map((s) => s.buffer)]);
};
