// Typed accessor for BuildCraft design tokens. Source of truth: tokens.json.
import tokens from './tokens.json';

export const designTokens = tokens;
export type DesignTokens = typeof tokens;

export const colors = tokens.color;
export const typography = tokens.typography;
export const spacing = tokens.spacing;
export const radius = tokens.radius;

export default designTokens;
