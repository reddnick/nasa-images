---
name: angular-feature
description: Step-by-step recipe and code patterns for a feature in apps/web — models, api, signal store with a state union, routed page with loading/error/empty/data states, presentational components, lazy routes. Use when creating or changing anything under apps/web/src/app/features/.
---

# angular-feature

Conventions are in `apps/web/CLAUDE.md`; this skill is the recipe. The
example domain is `recipe` — rename everything.

## Order of work

1. `data/recipe.models.ts` — the DTO (what the API sends) and the model
   (what the app uses). Keep them separate even when identical today.
2. `data/recipe.mapper.ts` — `toRecipe(dto)`; dates become `Date`, nulls
   become explicit.
3. `data/recipe.api.ts` — one method per endpoint, unwraps `{ data }`.
4. `state/recipe.store.ts` + spec — state union, actions, derived signals.
5. `pages/recipe-list/` — page + template + spec, four states.
6. `components/` — presentational pieces the page needs.
7. `recipe.routes.ts`, `index.ts`, wire into `app.routes.ts`.

Before creating a UI piece, look in `shared/ui/` — reuse beats a near-copy.

## Models and mapper

```ts
// data/recipe.models.ts
export interface RecipeDto {
    readonly id: string;
    readonly title: string;
    readonly createdAt: string;
}

export interface Recipe {
    readonly id: string;
    readonly title: string;
    readonly createdAt: Date;
}
```

```ts
// data/recipe.mapper.ts
export function toRecipe(dto: RecipeDto): Recipe {
    return { id: dto.id, title: dto.title, createdAt: new Date(dto.createdAt) };
}
```

## Api

```ts
// data/recipe.api.ts
@Injectable({ providedIn: 'root' })
export class RecipeApi {
    private readonly http = inject(HttpClient);

    list(): Observable<Recipe[]> {
        return this.http.get<ApiEnvelope<RecipeDto[]>>('/recipes').pipe(map(res => res.data.map(toRecipe)));
    }
}
```

Relative URLs; `core/http/api-base-url.interceptor.ts` prefixes
`API_BASE_URL`. Errors arrive already mapped to `AppError` by
`core/http/error.interceptor.ts`.

## Store

```ts
// state/recipe.store.ts
export type RecipeListState =
    | { readonly status: 'loading' }
    | { readonly status: 'error'; readonly error: AppError }
    | { readonly status: 'ready'; readonly items: readonly Recipe[] };

@Injectable()
export class RecipeStore {
    private readonly api = inject(RecipeApi);
    private readonly state = signal<RecipeListState>({ status: 'loading' });
    private requestId = 0;

    readonly view = this.state.asReadonly();
    readonly count = computed(() => {
        const state = this.state();
        return state.status === 'ready' ? state.items.length : 0;
    });

    async load(): Promise<void> {
        const id = ++this.requestId; // a slow older response must not overwrite a newer one
        this.state.set({ status: 'loading' });
        try {
            const items = await firstValueFrom(this.api.list());
            if (id === this.requestId) this.state.set({ status: 'ready', items });
        } catch (error) {
            if (id === this.requestId) this.state.set({ status: 'error', error: toAppError(error) });
        }
    }
}
```

- Provided **at the page** (`providers: [RecipeStore]`) so it dies with the
  route; `providedIn: 'root'` only for state shared across routes.
- Expose read-only signals; mutate only through methods.
- For search-as-you-type use RxJS (`debounceTime` + `switchMap`) inside the
  store and expose the result with `toSignal`.
- `httpResource()` is fine for a simple read-only view; switch to a store
  the moment there are writes or cross-view state.

## Page

```ts
// pages/recipe-list/recipe-list.page.ts
@Component({
    selector: 'app-recipe-list-page',
    imports: [RecipeCardComponent, SpinnerComponent, ErrorStateComponent, EmptyStateComponent],
    providers: [RecipeStore],
    templateUrl: './recipe-list.page.html',
    styleUrl: './recipe-list.page.scss',
})
export class RecipeListPage implements OnInit {
    protected readonly store = inject(RecipeStore);
    private readonly router = inject(Router);

    ngOnInit(): void {
        void this.store.load();
    }

    protected open(id: string): void {
        void this.router.navigate(['/recipes', id]);
    }
}
```

```html
<!-- pages/recipe-list/recipe-list.page.html -->
@let view = store.view();
@if (view.status === 'loading') {
    <app-spinner label="Loading recipes" />
} @else if (view.status === 'error') {
    <app-error-state [message]="view.error.message" (retry)="store.load()" />
} @else if (view.items.length === 0) {
    <app-empty-state title="No recipes yet" />
} @else {
    <ul class="recipe-list">
        @for (recipe of view.items; track recipe.id) {
            <li><app-recipe-card [recipe]="recipe" (open)="open($event)" /></li>
        }
    </ul>
}
```

## Presentational component

```ts
@Component({
    selector: 'app-recipe-card',
    imports: [DatePipe],
    template: `
        <button type="button" class="card" (click)="open.emit(recipe().id)">
            <h3>{{ recipe().title }}</h3>
            <time [attr.datetime]="recipe().createdAt.toISOString()">{{ recipe().createdAt | date }}</time>
        </button>
    `,
    styleUrl: './recipe-card.component.scss',
})
export class RecipeCardComponent {
    readonly recipe = input.required<Recipe>();
    readonly open = output<string>();
}
```

## Routes and public API

```ts
// recipe.routes.ts
export const RECIPE_ROUTES: Routes = [
    { path: '', loadComponent: () => import('./pages/recipe-list/recipe-list.page').then(m => m.RecipeListPage) },
    { path: ':id', loadComponent: () => import('./pages/recipe-detail/recipe-detail.page').then(m => m.RecipeDetailPage) },
];

// index.ts — what other features may import
export { RECIPE_ROUTES } from './recipe.routes';

// app.routes.ts
{ path: 'recipes', loadChildren: () => import('./features/recipe').then(m => m.RECIPE_ROUTES) },
```

## Core pieces (create once)

- `core/http/error.interceptor.ts` — `HttpErrorResponse` → `AppError { code, message, status, details? }`
  reading the API's `{ error: { code, message } }`; network failure →
  `code: 'network.unreachable'`.
- `core/http/api-base-url.interceptor.ts` — prefixes relative URLs.
- `core/config/api-base-url.token.ts` — `API_BASE_URL` from `environment`.
- `shared/ui/` — `SpinnerComponent`, `ErrorStateComponent` (message +
  retry), `EmptyStateComponent`.

## Checklist before ticking

- [ ] no `changeDetection` (OnPush is the default), `inject()`, `input()`/`output()`, `@if`/`@for` with `track`
- [ ] four states rendered and tested
- [ ] no `HttpClient` outside `*.api.ts`, no logic in the page beyond forwarding
- [ ] interactive elements are buttons/links with accessible names
- [ ] styles use tokens; works at 360 px
