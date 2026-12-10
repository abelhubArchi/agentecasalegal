<script>
    import { page } from '$app/stores';
    import { empresaStore } from '$lib/stores/empresa.js';

    let { children } = $props();
    let empresaSlug = $derived($page.params.empresaSlug);

    $effect(() => {
        if (empresaSlug) {
            empresaStore.init(empresaSlug);
        }
    });
</script>

<svelte:head>
    <link rel="manifest" crossorigin="use-credentials" href="/manifest.webmanifest?slug={empresaSlug}" />
</svelte:head>

{@render children?.()}
