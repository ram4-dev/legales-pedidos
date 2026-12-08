import type { Track } from './vocabulary.ts';

// Las personas y sus roles. El registro lo maneja la API de permisos; app recibe una copia por RUTA_PERSONAS.

export type UserId = string;   // 'ana', 'carla'…: el valor de X-User
export const AREAS = ['purchasing', 'sales', 'other'] as const;
export type Area = (typeof AREAS)[number];
export const ROLES = ['requester', 'legal', 'employee', 'admin'] as const;
export type Role = (typeof ROLES)[number];

interface UserBase { readonly id: UserId; readonly email: string; readonly name: string }
export type Requester = UserBase & { readonly role: 'requester'; readonly area: 'purchasing' | 'sales' };
export type LegalPerson = UserBase & { readonly role: 'legal'; readonly task: Track };   // una sola tarea
export type Employee = UserBase & { readonly role: 'employee'; readonly area: 'other' };
export type Admin = UserBase & { readonly role: 'admin' };   // de la demo: ve auditoría, métricas y todos los avisos; sobre un pedido es otro empleado
export type User = Requester | LegalPerson | Employee | Admin;

export function isLegal(u: User): u is LegalPerson {
  return u.role === 'legal';
}

export function isAdmin(u: User): u is Admin {
  return u.role === 'admin';
}
