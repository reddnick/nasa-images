import { Component } from '@angular/core';
import { RouterLink, RouterOutlet } from '@angular/router';

/** The shell: a sticky header and the routed page. No logic lives here. */
@Component({
    selector: 'app-root',
    imports: [RouterOutlet, RouterLink],
    templateUrl: './app.component.html',
    styleUrl: './app.component.scss',
})
export class AppComponent {
    protected readonly appName = 'NASA Image Search';
}
