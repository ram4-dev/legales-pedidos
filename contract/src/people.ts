import type { Track } from './vocabulary.ts';

// People and their roles. The permissions API owns the registry; app gets a copy through PEOPLE_PATH.

export type UserId = string;   // 'ana', 'carla'…: the value of X-User
export const AREAS = ['purchasing', 'sales', 'other'] as const;
export type Area = (typeof AREAS)[number];
export const ROLES = ['requester', 'legal', 'employee', 'admin'] as const;
export type Role = (typeof ROLES)[number];

interface UserBase { readonly id: UserId; readonly email: string; readonly name: string }
export type Requester = UserBase & { readonly role: 'requester'; readonly area: 'purchasing' | 'sales' };
export type LegalPerson = UserBase & { readonly role: 'legal'; readonly task: Track };   // a single task
export type Employee = UserBase & { readonly role: 'employee'; readonly area: 'other' };
export type Admin = UserBase & { readonly role: 'admin' };   // demo only: sees audit, metrics and all notices; on a request it is just another employee
export type User = Requester | LegalPerson | Employee | Admin;

export function isLegal(u: User): u is LegalPerson {
  return u.role === 'legal';
}

export function isAdmin(u: User): u is Admin {
  return u.role === 'admin';
}
