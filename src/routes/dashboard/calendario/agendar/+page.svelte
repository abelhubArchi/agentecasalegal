<script>
    import { goto } from "$app/navigation";
    import { page } from "$app/stores";
    import { addEvento } from "$lib/firebase/agenda.js";
    import { authStore } from "$lib/stores/auth.js";
    import { tenantPath } from "$lib/firebase/tenant.js";

    let empresaSlug = $derived($page.params.empresaSlug || null);

    let isScheduling = $state(false);
    let scheduled = $state(false);
    let titulo = $state("");
    let fecha = $state("");
    let hora = $state("10:00");
    let participantes = $state("");
    let modalidad = $state("virtual");
    let notas = $state("");

    async function scheduleMeeting() {
        if (!titulo.trim() || !fecha || !hora) return;
        isScheduling = true;
        try {
            const [y, m, d] = fecha.split("-").map(Number);
            const [hh, mm] = hora.split(":").map(Number);
            const fechaHora = new Date(y, m - 1, d, hh, mm);
            await addEvento({
                titulo: titulo.trim(),
                tipo: "Reunión Cliente",
                fechaHora,
                asignadoA: $authStore.user?.uid || "todos",
                participantes: participantes.trim(),
                modalidad,
                notas: notas.trim(),
                estado: "Pendiente",
                creadoPor: $authStore.user?.uid || "Sistema",
            });
            scheduled = true;
            setTimeout(() => {
                goto(tenantPath("/dashboard/calendario", empresaSlug));
            }, 1500);
        } catch (err) {
            console.error(err);
            alert("No se pudo agendar la reunión.");
        } finally {
            isScheduling = false;
        }
    }
</script>

<div class="p-lg max-w-[800px] mx-auto w-full">
    <div class="mb-xl flex items-center gap-md">
        <button
            onclick={() => goto(tenantPath("/dashboard/calendario", empresaSlug))}
            class="w-10 h-10 rounded-full bg-surface-container flex items-center justify-center hover:bg-surface-container-high transition-colors"
        >
            <span class="material-symbols-outlined">arrow_back</span>
        </button>
        <div>
            <h2 class="text-headline-xl font-headline-xl text-on-surface">
                Agendar Reunión
            </h2>
            <p class="text-body-lg text-on-surface-variant">
                Programa una nueva cita con clientes o equipo interno.
            </p>
        </div>
    </div>

    {#if scheduled}
        <div
            class="bg-primary/10 border-2 border-primary text-primary p-xl rounded-2xl mb-lg text-center font-bold text-headline-md flex flex-col items-center gap-md animation-scale"
        >
            <span class="material-symbols-outlined text-[64px]">
                event_available
            </span>
            ¡Reunión Agendada Exitosamente!
            <p class="text-body-md font-normal text-on-surface-variant">
                Redirigiendo al calendario...
            </p>
        </div>
    {:else}
        <div class="glass-card rounded-2xl overflow-hidden shadow-sm">
            <form
                onsubmit={(e) => {
                    e.preventDefault();
                    scheduleMeeting();
                }}
                class="p-xl space-y-lg"
            >
                <!-- Tipo de Reunión -->
                <div>
                    <label
                        for="reunionAsunto"
                        class="block text-label-sm text-on-surface-variant font-bold mb-sm uppercase"
                    >
                        Asunto / Tipo de Reunión
                    </label>
                    <input
                        id="reunionAsunto"
                        type="text"
                        bind:value={titulo}
                        placeholder="Ej. Conciliación Caso #772-23"
                        required
                        class="w-full bg-surface-container-lowest border border-outline-variant rounded-lg py-md px-md text-headline-md focus:ring-2 focus:ring-primary/20"
                    />
                </div>

                <!-- Fecha y Hora -->
                <div class="grid grid-cols-1 md:grid-cols-2 gap-lg">
                    <div class="space-y-xs">
                        <label
                            for="reunionFecha"
                            class="block text-label-sm text-on-surface-variant font-bold uppercase"
                        >
                            Fecha
                        </label>
                        <div class="relative">
                            <span
                                class="material-symbols-outlined absolute left-md top-1/2 -translate-y-1/2 text-on-surface-variant"
                            >
                                calendar_today
                            </span>
                            <input
                                id="reunionFecha"
                                type="date"
                                bind:value={fecha}
                                required
                                class="w-full pl-12 bg-surface-container-lowest border border-outline-variant rounded-lg py-sm px-md text-body-md focus:ring-2 focus:ring-primary/20"
                            />
                        </div>
                    </div>
                    <div class="space-y-xs">
                        <label
                            for="reunionHora"
                            class="block text-label-sm text-on-surface-variant font-bold uppercase"
                        >
                            Hora
                        </label>
                        <div class="relative">
                            <span
                                class="material-symbols-outlined absolute left-md top-1/2 -translate-y-1/2 text-on-surface-variant"
                            >
                                schedule
                            </span>
                            <input
                                id="reunionHora"
                                type="time"
                                bind:value={hora}
                                required
                                class="w-full pl-12 bg-surface-container-lowest border border-outline-variant rounded-lg py-sm px-md text-body-md focus:ring-2 focus:ring-primary/20"
                            />
                        </div>
                    </div>
                </div>

                <!-- Participantes -->
                <div class="space-y-xs">
                    <label
                        for="reunionParticipantes"
                        class="block text-label-sm text-on-surface-variant font-bold uppercase"
                    >
                        Participantes (Emails separados por coma)
                    </label>
                    <div class="relative">
                        <span
                            class="material-symbols-outlined absolute left-md top-1/2 -translate-y-1/2 text-on-surface-variant"
                        >
                            group
                        </span>
                        <input
                            id="reunionParticipantes"
                            type="text"
                            bind:value={participantes}
                            placeholder="cliente@email.com, abogado@casalegal.com"
                            class="w-full pl-12 bg-surface-container-lowest border border-outline-variant rounded-lg py-sm px-md text-body-md focus:ring-2 focus:ring-primary/20"
                        />
                    </div>
                </div>

                <!-- Modalidad -->
                <div class="space-y-sm">
                    <span
                        class="block text-label-sm text-on-surface-variant font-bold uppercase"
                    >
                        Modalidad
                    </span>
                    <div class="flex gap-md">
                        <label
                            class="flex-1 flex items-center gap-sm p-md border border-outline-variant rounded-xl cursor-pointer hover:bg-surface-container transition-colors has-[:checked]:border-primary has-[:checked]:bg-primary/5 has-[:checked]:text-primary"
                        >
                            <input
                                type="radio"
                                name="modalidad"
                                value="virtual"
                                bind:group={modalidad}
                                class="text-primary focus:ring-primary"
                            />
                            <span class="material-symbols-outlined">
                                videocam
                            </span>
                            <span class="font-bold">Virtual (Meet/Zoom)</span>
                        </label>
                        <label
                            class="flex-1 flex items-center gap-sm p-md border border-outline-variant rounded-xl cursor-pointer hover:bg-surface-container transition-colors has-[:checked]:border-secondary has-[:checked]:bg-secondary/5 has-[:checked]:text-secondary"
                        >
                            <input
                                type="radio"
                                name="modalidad"
                                value="presencial"
                                bind:group={modalidad}
                                class="text-secondary focus:ring-secondary"
                            />
                            <span class="material-symbols-outlined">
                                domain
                            </span>
                            <span class="font-bold">Presencial (Oficina)</span>
                        </label>
                    </div>
                </div>

                <!-- Detalles -->
                <div class="space-y-xs">
                    <label
                        for="reunionNotas"
                        class="block text-label-sm text-on-surface-variant font-bold uppercase"
                    >
                        Detalles / Enlace
                    </label>
                    <textarea
                        id="reunionNotas"
                        rows="3"
                        bind:value={notas}
                        placeholder="Añade contexto o enlace a la reunión..."
                        class="w-full bg-surface-container-lowest border border-outline-variant rounded-lg py-sm px-md text-body-md focus:ring-2 focus:ring-primary/20"
                    ></textarea>
                </div>

                <!-- Acción -->
                <div class="pt-lg flex justify-end">
                    <button
                        type="submit"
                        disabled={isScheduling}
                        class="w-full md:w-auto px-xl py-md rounded-xl font-bold bg-primary text-on-primary shadow-lg shadow-primary/20 hover:scale-105 transition-transform disabled:scale-100 disabled:opacity-70 flex items-center justify-center gap-sm text-headline-md"
                    >
                        {#if isScheduling}
                            <span
                                class="material-symbols-outlined animate-spin"
                            >
                                progress_activity
                            </span> Programando...
                        {:else}
                            <span class="material-symbols-outlined">
                                event_available
                            </span> Confirmar Reunión
                        {/if}
                    </button>
                </div>
            </form>
        </div>
    {/if}
</div>

<style>
    .animation-scale {
        animation: pop 0.4s cubic-bezier(0.175, 0.885, 0.32, 1.275);
    }
    @keyframes pop {
        from {
            transform: scale(0.9);
            opacity: 0;
        }
        to {
            transform: scale(1);
            opacity: 1;
        }
    }
</style>
