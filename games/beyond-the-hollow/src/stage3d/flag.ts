/** 2.5D prototype switch: ?3d in the URL or a VITE_STAGE3D=1 build. Kept apart from Stage3D so Three.js loads only when used. */
export const STAGE3D_FLAG = import.meta.env.VITE_STAGE3D === '1' || /[?&]3d\b/.test(location.search);
/** levels the prototype covers */
export const STAGE3D_LEVELS = ['station'];
