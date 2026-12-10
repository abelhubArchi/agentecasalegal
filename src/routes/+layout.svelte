<script>
    import "../app.css";
    import { onMount } from "svelte";
    import { authStore } from "$lib/stores/auth.js";
    import {
        empresaStore,
        isModuloHabilitadoParaEmpresa,
    } from "$lib/stores/empresa.js";
    import { goto } from "$app/navigation";
    import { page } from "$app/stores";
    import { updateBrowserIcons } from "$lib/utils/imageOptimizer.js";
    import { stripTenantPrefix, tenantPath } from "$lib/firebase/tenant.js";

    let { children } = $props();

    onMount(() => {
        authStore.init();
        empresaStore.init();
    });

    $effect(() => {
        const slug = $page.params.empresaSlug || null;
        authStore.syncTenant(slug);
    });

    $effect(() => {
        if ($empresaStore?.logoUrl) {
            updateBrowserIcons($empresaStore.logoUrl);
        }
    });

    function getModuloFromLocalPath(localPath) {
        if (!localPath) return null;
        if (localPath.startsWith('/presentacion')) return 'presentacion';
        if (localPath.startsWith('/dashboard/clientes')) return 'clientes';
        if (localPath.startsWith('/dashboard/casos')) return 'casos';
        if (localPath.startsWith('/dashboard/calendario')) return 'calendario';
        if (localPath.startsWith('/dashboard/equipo')) return 'equipo';
        if (localPath.startsWith('/dashboard/cuentas')) return 'cuentas';
        if (localPath.startsWith('/dashboard/documentos')) return 'documentos';
        if (localPath.startsWith('/dashboard/chatlegal') || localPath.startsWith('/dashboard/chatflau')) return 'chatlegal';
        return null;
    }

    $effect(() => {
        if (typeof window !== "undefined") {
            const slug = $page.params.empresaSlug || null;
            const localPath = stripTenantPrefix($page.url.pathname, slug);
            if (localPath.startsWith('/dashboard') || localPath.startsWith('/presentacion')) {
                const mod = getModuloFromLocalPath(localPath);
                if (!mod || !slug || $empresaStore?.slug !== slug || isModuloHabilitadoParaEmpresa($empresaStore, mod)) {
                    const key = slug ? `lastPath_${slug}` : 'lastPath_master';
                    localStorage.setItem(key, tenantPath(localPath, slug));
                }
            }
        }
    });

    $effect(() => {
        // Routing logic based on auth state and tenant URL isolation
        if (!$authStore.loading) {
            const pathname = $page.url.pathname;
            const empresaSlug = $page.params.empresaSlug || null;
            const localPath = stripTenantPrefix(pathname, empresaSlug);
            const isSetupPage = localPath.startsWith("/setup");
            const isDashboard = localPath.startsWith("/dashboard");
            const isPresentacion = localPath.startsWith("/presentacion");
            const isChatLegalPublic =
                pathname.startsWith("/chatlegal/") ||
                pathname.startsWith("/secreto/");
            const isLogin = empresaSlug
                ? pathname === `/${empresaSlug}` ||
                  pathname === `/${empresaSlug}/`
                : pathname === "/";

            if ($authStore.user) {
                const hasGuide = $authStore.profile?.guide;
                const isEmployee =
                    $authStore.profile?.rol || $authStore.profile?.nivelAcceso;
                const isValidProfileForTenant = Boolean(
                    $authStore.profile && (hasGuide || isEmployee),
                );

                if (empresaSlug) {
                    // Dentro de una firma clonada: /[empresaSlug]/...
                    if (isValidProfileForTenant) {
                        if (isLogin || isSetupPage) {
                            const saved =
                                typeof window !== "undefined"
                                    ? localStorage.getItem(
                                          `lastPath_${empresaSlug}`,
                                      )
                                    : null;
                            const target =
                                saved && saved.startsWith(`/${empresaSlug}/`)
                                    ? saved
                                    : `/${empresaSlug}/dashboard`;
                            goto(target);
                        } else {
                            const moduloRuta = getModuloFromLocalPath(localPath);
                            if (
                                moduloRuta &&
                                $empresaStore?.slug === empresaSlug &&
                                !isModuloHabilitadoParaEmpresa($empresaStore, moduloRuta)
                            ) {
                                goto(`/${empresaSlug}/dashboard`);
                            }
                        }
                    } else if (!isLogin && !isChatLegalPublic) {
                        // El usuario autenticado no pertenece a esta firma clonada -> volver al login de ESTA firma
                        goto(`/${empresaSlug}`);
                    }
                } else {
                    // Dentro de Casa Legal Master
                    if (isValidProfileForTenant) {
                        if (pathname === "/" || isSetupPage) {
                            const lastPath =
                                (typeof window !== "undefined" &&
                                    localStorage.getItem("lastPath_master")) ||
                                "/dashboard";
                            goto(
                                lastPath.startsWith("/dashboard") ||
                                    lastPath.startsWith("/presentacion")
                                    ? lastPath
                                    : "/dashboard",
                            );
                        }
                    } else {
                        if (
                            !isSetupPage &&
                            !isChatLegalPublic &&
                            !isPresentacion &&
                            pathname !== "/"
                        ) {
                            goto("/setup");
                        }
                    }
                }
            } else {
                // User is NOT logged in
                if (!isLogin && !isChatLegalPublic) {
                    goto(empresaSlug ? `/${empresaSlug}` : "/");
                }
            }
        }
    });
</script>

<svelte:head>
    <title
        >{$empresaStore?.nombre
            ? `${$empresaStore.nombre} - Sistema de Gestión Legal`
            : "Casa Legal Plan - AI Management"}</title
    >
    {#if $empresaStore?.logoUrl}
        <link rel="icon" type="image/png" href={$empresaStore.logoUrl} />
        <link rel="apple-touch-icon" href={$empresaStore.logoUrl} />
    {:else}
        <link rel="icon" type="image/png" href="/legal.png" />
        <link rel="apple-touch-icon" href="/legal.png" />
    {/if}
    <meta name="apple-mobile-web-app-capable" content="yes" />
    <meta
        name="apple-mobile-web-app-status-bar-style"
        content="black-translucent"
    />
    <meta
        name="apple-mobile-web-app-title"
        content={$empresaStore?.nombre || "Casa Legal"}
    />
    <meta
        name="application-name"
        content={$empresaStore?.nombre || "Casa Legal"}
    />
    <meta
        name="theme-color"
        content={$empresaStore?.colorPrimario || "#006a39"}
    />
    <link
        href="https://fonts.googleapis.com/css2?family=Outfit:wght@300;400;500;600;700;800&family=Source+Sans+3:ital,wght@0,300..900;1,300..900&family=Source+Serif+4:ital,opsz,wght@0,8..60,300..900;1,8..60,300..900&family=Share+Tech+Mono&family=Fira+Code:wght@400;500;700&display=swap"
        rel="stylesheet"
    />
    <link
        href="https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:opsz,wght,FILL,GRAD@20..48,100..700,0..1,-50..200"
        rel="stylesheet"
    />
</svelte:head>

{#if $authStore.loading}
    <div class="loading-screen">
        <span class="loader"></span>
    </div>
{:else}
    {@render children?.()}
{/if}
