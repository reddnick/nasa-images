import base from '@primeuix/themes/aura/base';
import button from '@primeuix/themes/aura/button';
import css from '@primeuix/themes/aura/css';
import iconfield from '@primeuix/themes/aura/iconfield';
import inputtext from '@primeuix/themes/aura/inputtext';
import progressspinner from '@primeuix/themes/aura/progressspinner';

/**
 * The Aura preset trimmed to the components this app renders (ADR-0004,
 * T052): the full preset carries design tokens for every PrimeNG component
 * and weighs 134 kB raw in the initial bundle. A component used without
 * its tokens here renders unstyled — add its entry when you add it.
 */
export const AuraPreset = {
    ...base,
    components: { button, iconfield, inputtext, progressspinner },
    css,
};
