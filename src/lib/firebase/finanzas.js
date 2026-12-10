import { db, storage } from './client.js';
import {
    collection,
    onSnapshot,
    addDoc,
    updateDoc,
    doc,
    deleteDoc,
    query,
    orderBy,
    where,
    getDocs,
    limit as fsLimit,
    serverTimestamp,
    writeBatch
} from 'firebase/firestore';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { registrarActividad } from './historial.js';
import { archivarCasosFinalizadosPorFecha } from './casos.js';

import { getTenantCollection, getTenantDoc } from './tenant.js';

const getTransaccionesCol = () => getTenantCollection('transacciones');
const getContratosCol = () => getTenantCollection('contratos_recurrentes');
const getCierresCol = () => getTenantCollection('cierres_caja');

/**
 * Determina si una transacción corresponde a un aporte o movimiento de Capital.
 */
export function isCapitalTx(data) {
    if (!data) return false;
    if (data.esCapital === true) return true;
    const cat = (data.categoria || '').trim().toLowerCase();
    return cat === 'capital' || cat.startsWith('capital');
}

/**
 * Verifica si una transacción pertenece al empleado según sus UIDs o nombre registrado.
 */
function matchesEmpleadoTransaction(data, allowedUids, nombreEmpleado = '') {
    if (!allowedUids || allowedUids.length === 0) return true;
    const matchCreadoPor = allowedUids.includes(data.creadoPor);
    const matchEmpleadoId = !!(data.empleadoId && allowedUids.includes(data.empleadoId));
    const matchAbogadoUid = !!(data.abogadoEncargadoUid && allowedUids.includes(data.abogadoEncargadoUid));
    const targetName = (nombreEmpleado || '').trim().toLowerCase();
    const txName = (data.creadoPorNombre || '').trim().toLowerCase();
    const matchNombre =
        (targetName && txName && targetName === txName) ||
        allowedUids.some(u => typeof u === 'string' && u.trim().toLowerCase() === txName && txName !== '');
    return matchCreadoPor || matchEmpleadoId || matchAbogadoUid || matchNombre;
}

export function subscribeToTransacciones(limiteOrCallback, callbackOpt) {
    let limite = 100;
    let callback;
    if (typeof limiteOrCallback === 'function') {
        callback = limiteOrCallback;
    } else {
        limite = limiteOrCallback;
        callback = callbackOpt;
    }

    const q = query(getTransaccionesCol(), orderBy('fechaHora', 'desc'), fsLimit(limite));
    return onSnapshot(q, (snapshot) => {
        const transacciones = [];
        snapshot.forEach((doc) => {
            transacciones.push({ id: doc.id, ...doc.data() });
        });
        if (callback) callback(transacciones);
    }, (error) => {
        console.warn("Error en subscribeToTransacciones:", error);
        if (callback) callback([]);
    });
}

/**
 * Suscribe al historial de cierres de caja en tiempo real
 */
export function subscribeToCierresCaja(callback) {
    const q = query(getCierresCol(), orderBy('fechaHora', 'desc'), fsLimit(50));
    return onSnapshot(q, (snapshot) => {
        const cierres = [];
        snapshot.forEach((doc) => {
            cierres.push({ id: doc.id, ...doc.data() });
        });
        callback(cierres);
    }, (err) => {
        console.warn("Error en subscribeToCierresCaja:", err);
        callback([]);
    });
}

/**
 * Calcula los totales financieros.
 * - Si soloAbiertas === true, solo toma en cuenta transacciones que NO hayan sido cerradas.
 * - Separa los ingresos reales de ventas (honorarios, trámites, servicios, alquileres)
 *   del Capital aportado por el Admin a los empleados.
 */
export async function getTotales(filtroUid = null, soloAbiertas = true, fechaCorte = null, altUids = []) {
    try {
        const snapshot = await getDocs(getTransaccionesCol());
        let ingresos = 0;
        let ingresosVentas = 0;
        let ingresosCapital = 0;
        let egresos = 0;
        let totalOperaciones = 0;
        const fechaLimite = fechaCorte ? (fechaCorte instanceof Date ? fechaCorte : new Date(fechaCorte)) : null;
        const allowedUids = filtroUid && filtroUid !== 'todos' ? [filtroUid, ...(Array.isArray(altUids) ? altUids : [])].filter(Boolean) : null;

        snapshot.forEach(docSnap => {
            const data = docSnap.data();
            const f = data.fechaHora?.toDate ? data.fechaHora.toDate() : (data.fechaHora ? new Date(data.fechaHora) : new Date(0));

            // Si hay fecha límite establecida
            if (fechaLimite && f > fechaLimite) {
                return;
            }

            // Si filtramos solo transacciones abiertas del turno actual:
            if (soloAbiertas && data.cerrado === true) {
                return;
            }
            if (allowedUids && !matchesEmpleadoTransaction(data, allowedUids)) {
                return;
            }

            const monto = Number(data.monto) || 0;
            if (data.tipo === 'Ingreso' || (isCapitalTx(data) && data.tipo !== 'Egreso')) {
                ingresos += monto;
                if (isCapitalTx(data)) {
                    ingresosCapital += monto;
                } else {
                    ingresosVentas += monto;
                }
                totalOperaciones++;
            } else if (data.tipo === 'Egreso') {
                egresos += monto;
                totalOperaciones++;
            }
        });

        return {
            ingresos,
            ingresosVentas,
            ingresosCapital,
            egresos,
            balance: ingresos - egresos,
            totalOperaciones
        };
    } catch (e) {
        console.warn("Error calculando totales:", e);
        return { ingresos: 0, ingresosVentas: 0, ingresosCapital: 0, egresos: 0, balance: 0, totalOperaciones: 0 };
    }
}

export async function getTransaccionesPorRango(inicio, fin, filtroUid = null, altUids = []) {
    const allowed = filtroUid && filtroUid !== 'todos' ? [filtroUid, ...(Array.isArray(altUids) ? altUids : [])].filter(Boolean) : null;

    try {
        const snapshot = await getDocs(getTransaccionesCol());
        const resultados = [];
        snapshot.forEach(docSnap => {
            const data = docSnap.data();
            const f = data.fechaHora?.toDate ? data.fechaHora.toDate() : (data.fechaHora ? new Date(data.fechaHora) : new Date(0));
            if (f >= inicio && f <= fin) {
                if (allowed && !matchesEmpleadoTransaction(data, allowed)) {
                    return;
                }
                resultados.push({ id: docSnap.id, ...data, fechaParsed: f });
            }
        });
        return resultados.sort((a, b) => (a.fechaHora?.toMillis ? a.fechaHora.toMillis() : (a.fechaParsed || 0)) - (b.fechaHora?.toMillis ? b.fechaHora.toMillis() : (b.fechaParsed || 0)));
    } catch (e) {
        console.warn("Error en getTransaccionesPorRango:", e);
        return [];
    }
}

/**
 * Obtiene el historial acumulado integral de un empleado (tanto abiertas como cerradas),
 * con todos sus ingresos (incluyendo Capital) y egresos registrados.
 */
export async function getHistorialAcumuladoEmpleado(empleadoUid, altUids = [], nombreEmpleado = '') {
    try {
        const snapshot = await getDocs(getTransaccionesCol());
        const allowed = [empleadoUid, ...(Array.isArray(altUids) ? altUids : []), nombreEmpleado].filter(Boolean);

        const transacciones = [];
        let totalIngresos = 0;
        let ingresosCapital = 0;
        let ingresosHonorarios = 0;
        let totalEgresos = 0;

        snapshot.forEach(docSnap => {
            const data = docSnap.data();
            if (!matchesEmpleadoTransaction(data, allowed, nombreEmpleado)) {
                return;
            }

            const monto = Number(data.monto) || 0;
            const esCap = isCapitalTx(data);

            if (data.tipo === 'Ingreso' || (esCap && data.tipo !== 'Egreso')) {
                totalIngresos += monto;
                if (esCap) {
                    ingresosCapital += monto;
                } else {
                    ingresosHonorarios += monto;
                }
            } else if (data.tipo === 'Egreso') {
                totalEgresos += monto;
            }

            const f = data.fechaHora?.toDate ? data.fechaHora.toDate() : (data.fechaHora ? new Date(data.fechaHora) : new Date(0));
            transacciones.push({
                id: docSnap.id,
                ...data,
                fechaParsed: f
            });
        });

        // Ordenar cronológicamente descendente
        transacciones.sort((a, b) => b.fechaParsed - a.fechaParsed);

        return {
            transacciones,
            totalIngresos,
            ingresosCapital,
            ingresosHonorarios,
            totalEgresos,
            balance: totalIngresos - totalEgresos,
            totalOperaciones: transacciones.length
        };
    } catch (err) {
        console.error("Error al obtener historial acumulado del empleado:", err);
        return {
            transacciones: [],
            totalIngresos: 0,
            ingresosCapital: 0,
            ingresosHonorarios: 0,
            totalEgresos: 0,
            balance: 0,
            totalOperaciones: 0
        };
    }
}

/**
 * Obtiene todas las transacciones abiertas que aún no han sido liquidadas / cerradas,
 * opcionalmente filtradas hasta una fecha y hora de corte exacta.
 */
export async function getTransaccionesAbiertas(empleados = [], fechaCorte = null, filtroEmpleadoUid = null) {
    const snapshot = await getDocs(getTransaccionesCol());
    const abiertas = [];
    let totalIngresos = 0;
    let ingresosVentas = 0;
    let ingresosCapital = 0;
    let totalEgresos = 0;
    const desglosePorEmpleadoMap = {};
    const desglosePorCategoriaMap = {};
    const fechaLimite = fechaCorte ? (fechaCorte instanceof Date ? fechaCorte : new Date(fechaCorte)) : null;
    const empTarget = filtroEmpleadoUid && filtroEmpleadoUid !== 'todos'
        ? empleados.find(e => e.authUid === filtroEmpleadoUid || e.id === filtroEmpleadoUid)
        : null;
    const targetNombreEmp = empTarget?.nombre || '';
    const allowedUids = filtroEmpleadoUid && filtroEmpleadoUid !== 'todos'
        ? [filtroEmpleadoUid, empTarget?.id, empTarget?.authUid, targetNombreEmp].filter(Boolean)
        : null;

    snapshot.forEach(docSnap => {
        const data = docSnap.data();
        if (data.cerrado === true) return; // Ya está cerrada

        const f = data.fechaHora?.toDate ? data.fechaHora.toDate() : (data.fechaHora ? new Date(data.fechaHora) : new Date(0));
        if (fechaLimite && f > fechaLimite) return; // Fuera del rango de corte seleccionado
        if (allowedUids && !matchesEmpleadoTransaction(data, allowedUids, targetNombreEmp)) return; // Fuera del empleado seleccionado

        const t = { id: docSnap.id, ...data, fechaParsed: f };
        abiertas.push(t);

        const monto = Number(data.monto) || 0;
        const tipo = data.tipo;
        const uid = data.creadoPor || 'desconocido';
        const emp = empleados.find(e => e.authUid === uid || e.id === uid);
        const nombreEmp = emp ? (emp.nombre + (emp.apellidos ? ` ${emp.apellidos}` : '')) : (data.creadoPorNombre || 'Personal / General');
        const cat = data.categoria || 'Sin Categoría';
        const esCap = isCapitalTx(data);
        const esIngresoReal = tipo === 'Ingreso' || (esCap && tipo !== 'Egreso');

        if (esIngresoReal) {
            totalIngresos += monto;
            if (esCap) {
                ingresosCapital += monto;
            } else {
                ingresosVentas += monto;
            }
        }
        if (tipo === 'Egreso') {
            totalEgresos += monto;
        }

        // Por Empleado
        if (!desglosePorEmpleadoMap[uid]) {
            desglosePorEmpleadoMap[uid] = {
                uid,
                nombre: nombreEmp,
                ingresos: 0,
                ingresosVentas: 0,
                ingresosCapital: 0,
                egresos: 0,
                balance: 0,
                operaciones: 0
            };
        }
        if (esIngresoReal) {
            desglosePorEmpleadoMap[uid].ingresos += monto;
            if (esCap) desglosePorEmpleadoMap[uid].ingresosCapital += monto;
            else desglosePorEmpleadoMap[uid].ingresosVentas += monto;
        }
        if (tipo === 'Egreso') {
            desglosePorEmpleadoMap[uid].egresos += monto;
        }
        desglosePorEmpleadoMap[uid].balance = desglosePorEmpleadoMap[uid].ingresos - desglosePorEmpleadoMap[uid].egresos;
        desglosePorEmpleadoMap[uid].operaciones++;

        // Por Categoría
        if (!desglosePorCategoriaMap[cat]) {
            desglosePorCategoriaMap[cat] = { total: 0, ingresos: 0, egresos: 0, count: 0 };
        }
        if (esIngresoReal) desglosePorCategoriaMap[cat].ingresos += monto;
        if (tipo === 'Egreso') desglosePorCategoriaMap[cat].egresos += monto;
        desglosePorCategoriaMap[cat].total += (esIngresoReal ? monto : -monto);
        desglosePorCategoriaMap[cat].count++;
    });

    return {
        transacciones: abiertas,
        totalIngresos,
        ingresosVentas,
        ingresosCapital,
        totalEgresos,
        saldoNeto: totalIngresos - totalEgresos,
        totalOperaciones: abiertas.length,
        desglosePorEmpleado: Object.values(desglosePorEmpleadoMap),
        desglosePorCategoria: desglosePorCategoriaMap
    };
}

/**
 * CIERRE DE CAJA PARA EL ADMINISTRADOR GENERAL
 * - Acepta fecha y hora exacta de corte.
 * - Archiva y mueve al historial todos los trámites finalizados en la fecha del corte.
 * - Liquida las transacciones abiertas hasta esa fecha/hora, dejando las cuentas de todos en Bs. 0.00.
 * - Guarda el acta inmutable en `cierres_caja`.
 */
export async function ejecutarCierreDeCaja({
    adminUid,
    adminNombre,
    adminEmail,
    observaciones = '',
    empleados = [],
    fechaCorte = new Date(),
    filtroEmpleadoUid = 'todos',
    tipoCierre = 'GENERAL'
}) {
    const dateCorte = fechaCorte instanceof Date ? fechaCorte : new Date(fechaCorte);
    const isIndividual = tipoCierre === 'INDIVIDUAL' || (filtroEmpleadoUid && filtroEmpleadoUid !== 'todos');

    const targetEmp = isIndividual
        ? empleados.find(e => e.authUid === filtroEmpleadoUid || e.id === filtroEmpleadoUid)
        : null;
    const targetNombre = targetEmp
        ? (targetEmp.nombre + (targetEmp.apellidos ? ` ${targetEmp.apellidos}` : ''))
        : (adminNombre || 'Empleado');

    // 1. Obtener datos exactos de transacciones abiertas hasta la fecha/hora de corte
    const balanceActual = await getTransaccionesAbiertas(empleados, dateCorte, isIndividual ? filtroEmpleadoUid : null);

    // Generar Folio formal de Cierre
    const snapCierres = await getDocs(getCierresCol());
    const numeroCierre = snapCierres.size + 1;
    const year = dateCorte.getFullYear();
    const month = String(dateCorte.getMonth() + 1).padStart(2, '0');
    const day = String(dateCorte.getDate()).padStart(2, '0');
    const prefix = isIndividual ? 'CORTE-EMP' : 'CORTE-GRAL';
    const folio = `${prefix}-${year}${month}${day}-${String(numeroCierre).padStart(3, '0')}`;

    // 2. Archivar casos/trámites finalizados a la fecha de corte
    const targetCasoUids = isIndividual
        ? [targetEmp?.authUid, targetEmp?.id, filtroEmpleadoUid].filter(Boolean)
        : null;
    const casosArchivados = await archivarCasosFinalizadosPorFecha(
        dateCorte,
        folio,
        targetCasoUids
    );

    const nuevoCierreData = {
        folio,
        tipoCierre: isIndividual ? 'INDIVIDUAL' : 'GENERAL',
        empleadoObjetivoUid: isIndividual ? (targetEmp?.authUid || targetEmp?.id || filtroEmpleadoUid) : 'todos',
        empleadoObjetivoNombre: isIndividual ? targetNombre : 'Todos los Empleados (General)',
        fechaHora: dateCorte,
        fechaCorte: dateCorte,
        cerradoPorUid: adminUid || 'admin',
        cerradoPorNombre: adminNombre || 'Administrador General',
        cerradoPorEmail: adminEmail || 'admin@casalegal.bo',
        totalIngresos: balanceActual.totalIngresos,
        ingresosVentas: balanceActual.ingresosVentas,
        ingresosCapital: balanceActual.ingresosCapital,
        totalEgresos: balanceActual.totalEgresos,
        saldoNeto: balanceActual.saldoNeto,
        cantidadTransacciones: balanceActual.totalOperaciones,
        desglosePorEmpleado: balanceActual.desglosePorEmpleado,
        desglosePorCategoria: balanceActual.desglosePorCategoria,
        casosArchivadosCount: casosArchivados.length,
        casosArchivadosIds: casosArchivados.map(c => c.id),
        observaciones: observaciones.trim() || (isIndividual ? `Cierre de caja individual de ${targetNombre} sin observaciones.` : 'Cierre de caja y arqueo general sin observaciones.'),
        transaccionesIds: balanceActual.transacciones.map(t => t.id),
        estado: 'LIQUIDADO_Y_CERRADO',
        createdAt: serverTimestamp()
    };

    // 3. Guardar documento oficial de Cierre
    const cierreDocRef = await addDoc(getCierresCol(), nuevoCierreData);
    const cierreId = cierreDocRef.id;

    // 4. Marcar todas las transacciones incluidas como cerradas en batches seguros (chunks de 400)
    if (balanceActual.transacciones.length > 0) {
        const chunkSize = 400;
        for (let i = 0; i < balanceActual.transacciones.length; i += chunkSize) {
            const chunk = balanceActual.transacciones.slice(i, i + chunkSize);
            const batch = writeBatch(db);
            chunk.forEach(tx => {
                const txRef = getTenantDoc('transacciones', tx.id);
                batch.update(txRef, {
                    cerrado: true,
                    cierreId: cierreId,
                    cierreFolio: folio,
                    cierreTipo: isIndividual ? 'INDIVIDUAL' : 'GENERAL',
                    fechaCierre: dateCorte
                });
            });
            await batch.commit();
        }
    }

    // 5. Registrar en bitácora de auditoría
    const tituloActividad = isIndividual ? `Cierre de Caja Individual (${targetNombre})` : 'Cierre de Caja General';
    const detalleActividad = isIndividual
        ? `Se ejecutó el Cierre de Caja ${folio} para ${targetNombre}. Recaudación: Bs. ${balanceActual.totalIngresos.toLocaleString('es-BO')}. Saldo liquidado a Bs. 0.00.`
        : `Se ejecutó con éxito el Cierre de Caja General ${folio}. Recaudación total: Bs. ${balanceActual.totalIngresos.toLocaleString('es-BO')}. Cuentas de todos restablecidas a Bs. 0.00.`;

    await registrarActividad(
        'Finanzas',
        tituloActividad,
        detalleActividad,
        adminNombre || 'Administrador General'
    );

    return {
        id: cierreId,
        ...nuevoCierreData
    };
}

export async function addTransaccion(transaccionData) {
    const res = await addDoc(getTransaccionesCol(), {
        ...transaccionData,
        cerrado: false, // Inicia abierta para el turno actual
        esCapital: isCapitalTx(transaccionData),
        createdAt: new Date()
    });

    await registrarActividad(
        'Finanzas',
        transaccionData.tipo === 'Ingreso' ? 'Nuevo Ingreso' : 'Nuevo Gasto',
        `Se registró un ${transaccionData.tipo} (${transaccionData.categoria}) por Bs. ${transaccionData.monto}: ${transaccionData.concepto}`,
        transaccionData.creadoPorNombre || transaccionData.creadoPor || 'Sistema'
    );

    return res;
}

export async function updateTransaccion(id, transaccionData) {
    const docRef = getTenantDoc('transacciones', id);
    return await updateDoc(docRef, {
        ...transaccionData,
        esCapital: isCapitalTx(transaccionData)
    });
}

export async function deleteTransaccion(id) {
    const docRef = getTenantDoc('transacciones', id);
    return await deleteDoc(docRef);
}

export async function uploadRecibo(file) {
    if (!file) return null;
    const fileName = `recibos/${Date.now()}_${file.name}`;
    const storageRef = ref(storage, fileName);

    await uploadBytes(storageRef, file);
    return await getDownloadURL(storageRef);
}

// Para la parte inmobiliaria / cobros recurrentes
export function subscribeToContratos(callback) {
    const q = query(getContratosCol(), orderBy('createdAt', 'desc'));
    return onSnapshot(q, (snapshot) => {
        const contratos = [];
        snapshot.forEach((doc) => {
            contratos.push({ id: doc.id, ...doc.data() });
        });
        callback(contratos);
    });
}

export async function addContratoRecurrente(contratoData) {
    return await addDoc(getContratosCol(), {
        ...contratoData,
        createdAt: new Date()
    });
}
