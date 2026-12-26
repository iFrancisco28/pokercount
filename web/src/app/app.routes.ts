import { inject } from '@angular/core';
import { CanActivateFn, Router, Routes } from '@angular/router';
import { AuthService } from './core/auth.service';

const loggedIn: CanActivateFn = (_route, state) => {
  const auth = inject(AuthService);
  return auth.isLoggedIn() ? true : inject(Router).createUrlTree(['/login'], { queryParams: { next: state.url } });
};

export const routes: Routes = [
  { path: 'privacidad', loadComponent: () => import('./pages/privacy.page').then((m) => m.PrivacyPage) },
  { path: 'login', loadComponent: () => import('./pages/login.page').then((m) => m.LoginPage) },
  { path: '', canActivate: [loggedIn], loadComponent: () => import('./pages/home.page').then((m) => m.HomePage) },
  { path: 'cuenta', canActivate: [loggedIn], loadComponent: () => import('./pages/account.page').then((m) => m.AccountPage) },
  { path: 'novedades', canActivate: [loggedIn], loadComponent: () => import('./pages/notices.page').then((m) => m.NoticesPage) },
  { path: 'join/:code', canActivate: [loggedIn], loadComponent: () => import('./pages/join.page').then((m) => m.JoinPage) },
  { path: 't/:id', canActivate: [loggedIn], loadComponent: () => import('./pages/tricount.page').then((m) => m.TricountPage) },
  { path: 't/:id/profiles', canActivate: [loggedIn], loadComponent: () => import('./pages/profiles.page').then((m) => m.ProfilesPage) },
  { path: 't/:id/log', canActivate: [loggedIn], loadComponent: () => import('./pages/log.page').then((m) => m.LogPage) },
  { path: 't/:id/ranking', canActivate: [loggedIn], loadComponent: () => import('./pages/ranking.page').then((m) => m.RankingPage) },
  { path: 't/:id/gastos', canActivate: [loggedIn], loadComponent: () => import('./pages/spending.page').then((m) => m.SpendingPage) },
  { path: 't/:id/new-game', canActivate: [loggedIn], loadComponent: () => import('./pages/new-game.page').then((m) => m.NewGamePage) },
  { path: 'games/:id', canActivate: [loggedIn], loadComponent: () => import('./pages/game.page').then((m) => m.GamePage) },
  { path: '**', redirectTo: '' },
];
