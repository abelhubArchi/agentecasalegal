import { writable } from 'svelte/store';
import { onAuthStateChanged } from 'firebase/auth';
import { auth, db, doc, getDoc } from '$lib/firebase/client.js';
import { collection, query, where, getDocs } from 'firebase/firestore';
import { getActiveTenantId, setActiveTenantId } from '$lib/firebase/tenant.js';
import { empresaStore } from './empresa.js';

function createAuthStore() {
    const { subscribe, set, update } = writable({
        user: null,
        profile: null,
        loading: true,
        error: null
    });

    let unsubscribeAuth;
    let currentLoadedTenant = undefined;

    async function loadUserProfileForTenant(user, explicitTenant = undefined) {
        if (!user) {
            set({ user: null, profile: null, loading: false, error: null });
            return;
        }
        try {
            let profile = null;
            const activeTenant = explicitTenant !== undefined ? explicitTenant : getActiveTenantId();
            currentLoadedTenant = activeTenant || null;

            // 1. Si estamos dentro de una URL de firma clonada (/[empresaSlug]/...), buscar SOLO en su subcolección aislada
            if (activeTenant) {
                try {
                    const qTenant = query(
                        collection(db, 'firmas_duplicadas', activeTenant, 'empleados'),
                        where('authUid', '==', user.uid)
                    );
                    const tenantSnap = await getDocs(qTenant);
                    if (!tenantSnap.empty) {
                        profile = tenantSnap.docs[0].data();
                    } else {
                        const firmaDoc = await getDoc(doc(db, 'firmas_duplicadas', activeTenant));
                        if (firmaDoc.exists()) {
                            const firmaData = firmaDoc.data();
                            const adminG = firmaData.administradorGeneral;
                            if (adminG?.authUid === user.uid || (adminG?.authEmail && adminG.authEmail === user.email) || (adminG?.email && adminG.email === user.email)) {
                                profile = {
                                    authUid: user.uid,
                                    nombre: adminG.nombre || 'Administrador General',
                                    name: adminG.nombre || 'Administrador General',
                                    cargo: adminG.cargo || 'Socio Director',
                                    title: adminG.cargo || 'Socio Director',
                                    email: user.email,
                                    rol: 'Administrador',
                                    role: 'admin',
                                    nivelAcceso: 'admin',
                                    empresaId: activeTenant,
                                    empresaSlug: activeTenant,
                                    empresaNombre: firmaData.nombre
                                };
                            }
                        }
                    }
                } catch (tenantErr) {
                    console.warn("Error leyendo perfil de firma duplicada:", tenantErr);
                }
            } else {
                // 2. Si estamos en Casa Legal Master (sin prefijo /[empresaSlug]):
                const q = query(collection(db, 'empleados'), where('authUid', '==', user.uid));
                const querySnapshot = await getDocs(q);

                if (!querySnapshot.empty) {
                    const matchingDoc = querySnapshot.docs.find(d => {
                        const dat = d.data();
                        return !dat.empresaId || dat.empresaId === 'casa_legal' || dat.empresaId === 'casa-legal' || dat.empresaId === 'default';
                    });
                    if (matchingDoc) {
                        profile = matchingDoc.data();
                    }
                }

                if (!profile) {
                    const docRef = doc(db, 'users', user.uid);
                    const docSnap = await getDoc(docRef);
                    if (docSnap.exists()) {
                        profile = docSnap.data();
                    }
                }
            }

            empresaStore.init(activeTenant || null);
            set({ user, profile, loading: false, error: null });
        } catch (err) {
            console.error("Error fetching user profile:", err);
            set({ user, profile: null, loading: false, error: err.message });
        }
    }

    function init() {
        if (unsubscribeAuth) unsubscribeAuth();

        unsubscribeAuth = onAuthStateChanged(auth, async (user) => {
            if (user) {
                await loadUserProfileForTenant(user);
            } else {
                empresaStore.init();
                set({ user: null, profile: null, loading: false, error: null });
            }
        });
    }

    return {
        subscribe,
        init,
        syncTenant: async (explicitTenant) => {
            const target = explicitTenant || null;
            if (target === currentLoadedTenant) return;
            currentLoadedTenant = target;
            if (auth.currentUser) {
                await loadUserProfileForTenant(auth.currentUser, target);
            } else {
                empresaStore.init(target);
            }
        },
        reloadProfile: async (explicitTenant = undefined) => {
            if (auth.currentUser) {
                await loadUserProfileForTenant(auth.currentUser, explicitTenant !== undefined ? explicitTenant : getActiveTenantId());
            }
        },
        updateProfile: (newProfileData) => {
            update(state => ({ ...state, profile: { ...state.profile, ...newProfileData } }));
        }
    };
}

export const authStore = createAuthStore();
