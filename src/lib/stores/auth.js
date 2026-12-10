import { writable } from 'svelte/store';
import { onAuthStateChanged } from 'firebase/auth';
import { auth, db, doc, getDoc } from '$lib/firebase/client.js';
import { collection, query, where, getDocs } from 'firebase/firestore';
import { setActiveTenantId } from '$lib/firebase/tenant.js';
import { empresaStore } from './empresa.js';

function createAuthStore() {
    const { subscribe, set, update } = writable({
        user: null,
        profile: null,
        loading: true,
        error: null
    });

    let unsubscribeAuth;

    function init() {
        if (unsubscribeAuth) unsubscribeAuth();
        
        unsubscribeAuth = onAuthStateChanged(auth, async (user) => {
            if (user) {
                try {
                    let profile = null;
                    const activeTenant = getActiveTenantId();
                    
                    // 1. Si hay un tenant activo (portal de una firma cliente), buscar en su subcolección aislada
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
                                    // Solo adoptar si este usuario autenticado corresponde explícitamente a este clon
                                    if (adminG?.authUid === user.uid || (adminG?.authEmail && adminG.authEmail === user.email)) {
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

                        // Si el usuario no pertenece a este clon, revertir inmediatamente a Casa Legal Master
                        if (!profile) {
                            console.warn(`Usuario ${user.email} no pertenece a la firma clonada '${activeTenant}'. Restaurando Casa Legal Master.`);
                            setActiveTenantId(null);
                        }
                    }

                    // 2. Si estamos en Casa Legal Master (sin tenant activo o restaurado):
                    const isMaster = !getActiveTenantId();
                    if (!profile && isMaster) {
                        const q = query(collection(db, 'empleados'), where('authUid', '==', user.uid));
                        const querySnapshot = await getDocs(q);
                        
                        if (!querySnapshot.empty) {
                            // Buscar documento nativo de Casa Legal (sin empresaId foráneo)
                            const matchingDoc = querySnapshot.docs.find(d => {
                                const dat = d.data();
                                return !dat.empresaId || dat.empresaId === 'casa_legal' || dat.empresaId === 'casa-legal' || dat.empresaId === 'default';
                            });
                            if (matchingDoc) {
                                profile = matchingDoc.data();
                            }
                        }
                        
                        // Si no se encontró en empleados de Casa Legal, consultar colección users
                        if (!profile) {
                            const docRef = doc(db, 'users', user.uid);
                            const docSnap = await getDoc(docRef);
                            if (docSnap.exists()) {
                                profile = docSnap.data();
                            }
                        }
                    }

                    // 3. Aislamiento Multi-Tenant estricto:
                    // Si el usuario navegó por un link de firma cliente (activeTenant válido), mantenerlo.
                    // Si el usuario está en el portal maestro de Casa Legal, jamás secuestrarlo a un clon.
                    if (getActiveTenantId()) {
                        setActiveTenantId(getActiveTenantId());
                    } else {
                        setActiveTenantId(null);
                    }
                    empresaStore.init();
                    
                    set({ user, profile, loading: false, error: null });
                } catch (err) {
                    console.error("Error fetching user profile:", err);
                    set({ user, profile: null, loading: false, error: err.message });
                }
            } else {
                set({ user: null, profile: null, loading: false, error: null });
            }
        });
    }

    return {
        subscribe,
        init,
        updateProfile: (newProfileData) => {
            update(state => ({ ...state, profile: { ...state.profile, ...newProfileData } }));
        }
    };
}

export const authStore = createAuthStore();
