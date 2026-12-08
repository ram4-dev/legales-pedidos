import type { Ruta } from './vocabulario.ts';

// Las personas y sus roles. El registro lo maneja la API de permisos; app recibe una copia por RUTA_PERSONAS.

export type UsuarioId = string;   // 'ana', 'carla'…: el valor de X-User
export const AREAS = ['compras', 'comercial', 'otra'] as const;
export type Area = (typeof AREAS)[number];
export const ROLES = ['solicitante', 'legales', 'empleado', 'admin'] as const;
export type Rol = (typeof ROLES)[number];

interface BaseUsuario { readonly id: UsuarioId; readonly email: string; readonly nombre: string }
export type Solicitante = BaseUsuario & { readonly rol: 'solicitante'; readonly area: 'compras' | 'comercial' };
export type PersonaLegales = BaseUsuario & { readonly rol: 'legales'; readonly tarea: Ruta };   // una sola tarea
export type Empleado = BaseUsuario & { readonly rol: 'empleado'; readonly area: 'otra' };
export type Admin = BaseUsuario & { readonly rol: 'admin' };   // de la demo: ve auditoría, métricas y todos los avisos; sobre un pedido es otro empleado
export type Usuario = Solicitante | PersonaLegales | Empleado | Admin;

export function esDeLegales(u: Usuario): u is PersonaLegales {
  return u.rol === 'legales';
}

export function esAdmin(u: Usuario): u is Admin {
  return u.rol === 'admin';
}
