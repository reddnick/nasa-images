// The public entry of the annotations domain (root CLAUDE.md → Architecture rules).
// Other domains and the app shell import from here and nowhere deeper.
import { EnvironmentProviders } from '@angular/core';
import { provideEffects } from '@ngrx/effects';
import { provideState } from '@ngrx/store';

import { annotationsEffects } from './state/annotations.effects';
import { ANNOTATIONS_FEATURE_KEY, annotationsReducer } from './state/annotations.reducer';

/**
 * The polygon editor's state and effects, provided on the route the viewer
 * opens over (polygon-editor plan § Web, as built): lazy, so nothing of it
 * reaches the initial bundle, and the effects start before that page renders.
 */
export const ANNOTATIONS_PROVIDERS: EnvironmentProviders[] = [
    provideState(ANNOTATIONS_FEATURE_KEY, annotationsReducer),
    provideEffects(annotationsEffects),
];

export type { AnnotatedImage, Polygon } from './data/annotation.models';
export { AnnotatedImagesControlComponent } from './components/annotated-images-control/annotated-images-control.component';
export { AnnotationsStorage } from './data/annotations-storage';
export type { AnnotationsSnapshot } from './data/annotations-storage';
export { annotationsActions } from './state/annotations.actions';
export {
    selectGestureActive,
    selectPersistable,
    selectStoredAnnotations,
    selectViewerOpen,
} from './state/annotations.selectors';
