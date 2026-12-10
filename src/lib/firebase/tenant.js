import { db } from './client.js';
import { collection, doc } from 'firebase/firestore';

const RESERVED_ROOT_SEGMENTS = new Set([
    '',
    'dashboard',
    'presentacion',
    'setup',
    'chatlegal',
    'secreto',
    'api',
    'manifest.webmanifest',
    'prototipo',
    'favicon.ico',
    'legal.png'
]);

/**
 * Extrae el slug de la firma desde una ruta URL (ej: '/fundacionlopez/dashboard' -> 'fundacionlopez').
 * Si la ruta pertenece al sistema maestro Casa Legal ('/', '/dashboard', '/presentacion', etc.), devuelve null.
 */
export function getTenantFromPath(pathname) {
    if (!pathname || typeof pathname !== 'string') return null;
    const segments = pathname.split('?')[0].split('#')[0].split('/').filter(Boolean);
    if (segments.length === 0) return null;
    const first = segments[0].trim().toLowerCase();
    if (!first || RESERVED_ROOT_SEGMENTS.has(first) || first.includes('.')) {
        return null;
    }
    return first;
}

/**
 * Obtiene el slug de la firma / inquilino actualmente activo EXCLUSIVAMENTE desde la URL actual.
 * Así Casa Legal (/dashboard) y cualquier clon (/fundacionlopez/dashboard) son 100% independientes
 * incluso en múltiples pestañas simultáneas sin contaminación por localStorage.
 */
export function getActiveTenantId() {
    if (typeof window === 'undefined') return null;
    try {
        return getTenantFromPath(window.location.pathname);
    } catch (e) {
        console.warn("Error leyendo tenant desde URL:", e);
    }
    return null;
}

/**
 * Conservado por compatibilidad sin contaminar el portal maestro en localStorage.
 */
export function setActiveTenantId(slug) {
    if (typeof window === 'undefined') return;
    try {
        localStorage.removeItem('current_tenant_slug');
    } catch (e) {}
}

/**
 * Prefija una ruta interna con `/{slug}` cuando estamos dentro del portal de una firma duplicada.
 * En Casa Legal Master devuelve la ruta raíz sin prefijo (ej: '/dashboard/clientes').
 */
export function tenantPath(path = '/dashboard', explicitSlug = undefined) {
    const slug = explicitSlug !== undefined
        ? (explicitSlug && !RESERVED_ROOT_SEGMENTS.has(String(explicitSlug).toLowerCase()) ? String(explicitSlug).trim().toLowerCase() : null)
        : getActiveTenantId();

    const cleanPath = path.startsWith('/') ? path : `/${path}`;
    if (!slug) return cleanPath;

    if (cleanPath === '/') return `/${slug}`;
    if (cleanPath === `/${slug}` || cleanPath.startsWith(`/${slug}/`)) return cleanPath;
    return `/${slug}${cleanPath}`;
}

/**
 * Quita el prefijo `/{slug}` de un pathname para comparar rutas activas en el menú.
 */
export function stripTenantPrefix(pathname, explicitSlug = undefined) {
    if (!pathname) return '/';
    const slug = explicitSlug !== undefined ? explicitSlug : getTenantFromPath(pathname);
    if (!slug) return pathname;
    const prefix = `/${slug}`;
    if (pathname === prefix) return '/';
    if (pathname.startsWith(`${prefix}/`)) {
        return pathname.slice(prefix.length) || '/';
    }
    return pathname;
}

/**
 * Devuelve la referencia a una colección scoped para el inquilino activo.
 * Si tenantId está activo: db/firmas_duplicadas/{tenantId}/{colName}
 * Si tenantId es null (Casa Legal): db/{colName}
 */
export function getTenantCollection(colName) {
    const tenantId = getActiveTenantId();
    if (tenantId) {
        return collection(db, 'firmas_duplicadas', tenantId, colName);
    }
    return collection(db, colName);
}

/**
 * Devuelve la referencia a un documento scoped para el inquilino activo.
 * Si tenantId está activo: db/firmas_duplicadas/{tenantId}/{colName}/{docId}
 * Si tenantId es null (Casa Legal): db/{colName}/{docId}
 */
export function getTenantDoc(colName, docId) {
    const tenantId = getActiveTenantId();
    if (tenantId) {
        return doc(db, 'firmas_duplicadas', tenantId, colName, docId);
    }
    return doc(db, colName, docId);
}
