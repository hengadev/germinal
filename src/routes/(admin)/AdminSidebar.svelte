<script lang="ts">
    import { onMount, tick } from "svelte";
    import { page } from "$app/state";
    import { DropdownMenu } from "bits-ui";

    import { ExternalLink, KeyRound, LogOut, EllipsisVertical, Moon, PanelLeftClose, PanelLeftOpen, Sun } from "@lucide/svelte";
    import { ADMIN_NAV_GROUPS, isAdminNavActive } from "./admin-nav";
    import NavBadge from "./NavBadge.svelte";
    import { adminDarkMode } from "#lib/stores/adminDarkMode.svelte.ts";
    import AppName from "#lib/components/AppName.svelte";
    import SiteClosed from "#lib/components/admin/SiteClosed.svelte";

    interface SidebarProps {
        data: {
            user: {
                id: string;
                email: string;
                role: string;
                createdAt: Date;
            };
            staffPortalUrl: string;
            moneyAlertsTotal: number | null;
            newDemandesCount: number;
        };
        siteClosed?: { forced: boolean } | null;
    }

    let { data, siteClosed = null }: SidebarProps = $props();

    // Sidebar collapse state, kept on this device. Read after mount so the server and the first paint agree.
    const COLLAPSED_KEY = "admin-sidebar-collapsed";
    let isCollapsed = $state(false);

    onMount(() => {
        isCollapsed = localStorage.getItem(COLLAPSED_KEY) === "true";
    });

    // The button that folds the menu, or the « G » that opens it again: one of the two is drawn.
    let fold = $state<HTMLButtonElement | null>(null);

    async function toggleSidebar() {
        const held = document.activeElement === fold;
        isCollapsed = !isCollapsed;
        localStorage.setItem(COLLAPSED_KEY, String(isCollapsed));
        // The button pressed is gone: the keyboard goes on from the one in its place.
        await tick();
        if (held) fold?.focus();
    }

    const isDark = $derived(adminDarkMode.get());

    // Collapsed, the badge is the only text left: the name carries it for a screen reader.
    const linkName = (label: string, badge: number | null) =>
        badge === null ? `${label}, nombre inconnu` : badge > 0 ? `${label}, ${badge} à voir` : label;

    // The account and its button: the menu is placed against them.
    let account = $state<HTMLElement | null>(null);
    // Signing out sends a form: outside the menu, which is gone once it closes.
    let logoutForm = $state<HTMLFormElement | null>(null);

    const ITEM =
        "flex cursor-pointer items-center gap-2.5 px-3 py-2 text-sm outline-none -outline-offset-2 select-none transition-colors focus-visible:ring-inset";
    const PLAIN = `${ITEM} text-foreground-alt data-highlighted:text-foreground data-highlighted:bg-muted`;

    // Tab does not leave the open menu: arrows move in it, Escape closes it.
    function holdInMenu(event: KeyboardEvent) {
        if (event.key === "Tab") event.preventDefault();
    }

    const badgeOf = (key: "moneyAlertsTotal" | "newDemandesCount" | undefined): number | null =>
        key ? data[key] : 0;
</script>

<!-- Desktop Sidebar Navigation -->
<aside
    class="ink-panel hidden lg:flex lg:flex-col shrink-0 rounded-[2rem] bg-background sticky top-4 m-4 mr-0 h-[calc(100vh-2rem)] transition-all duration-300 {isCollapsed
 ? 'lg:w-20'
 : 'lg:w-64'}"
 aria-label="Menu principal"
>
    <!-- The name, and beside it the button that folds the menu. Folded, the « G » opens it again. -->
    <div class="flex items-center justify-between pt-6 pb-3 {isCollapsed ? 'px-3' : 'pl-6 pr-4'}">
        {#if !isCollapsed}
            <AppName app="admin" />
            <button
                type="button"
                bind:this={fold}
                onclick={toggleSidebar}
                class="flex size-10 shrink-0 items-center justify-center rounded-full text-foreground-alt transition-colors hover:bg-surface-hover hover:text-foreground"
                aria-label="Réduire la barre latérale"
                title="Réduire la barre latérale"
            >
                <PanelLeftClose size={19} strokeWidth={1.5} aria-hidden="true" />
            </button>
        {:else}
            <button
                type="button"
                bind:this={fold}
                onclick={toggleSidebar}
                class="group/fold relative mx-auto flex size-11 items-center justify-center rounded-full text-foreground transition-colors hover:bg-surface-hover"
                aria-label="Agrandir la barre latérale"
                title="Agrandir la barre latérale"
            >
                <span class="font-serif text-2xl leading-none transition-opacity group-hover/fold:opacity-0 group-focus-visible/fold:opacity-0" aria-hidden="true">G</span>
                <PanelLeftOpen
                    size={19}
                    strokeWidth={1.5}
                    class="absolute opacity-0 transition-opacity group-hover/fold:opacity-100 group-focus-visible/fold:opacity-100"
                    aria-hidden="true"
                />
            </button>
        {/if}
    </div>

    {#if siteClosed}
        <SiteClosed forced={siteClosed.forced} look={isCollapsed ? 'narrow' : 'menu'} />
    {/if}

    <!-- Navigation Items -->
    <nav class="flex-1 overflow-y-auto py-6 [@media(max-height:860px)]:py-2 {isCollapsed ? 'px-3' : 'px-4'}" aria-label="Menu principal">
        {#each ADMIN_NAV_GROUPS as group, groupIndex (group.label)}
            {#if isCollapsed}
                {#if groupIndex > 0}
                    <div class="my-3 [@media(max-height:860px)]:my-1.5 mx-3 border-t border-border-card" role="separator"></div>
                {/if}
            {:else}
                <p class="px-3 {groupIndex > 0 ? 'pt-4 [@media(max-height:860px)]:pt-2' : ''} pb-1 text-xs text-muted-foreground">{group.label}</p>
            {/if}
            <ul class="space-y-0.5" aria-label={group.label}>
                {#each group.items as item (item.href)}
                    {@const active = isAdminNavActive(item.href, page.url.pathname)}
                    {@const badge = badgeOf(item.badge)}
                    <li>
                        <a
                            href={item.href}
                            class="relative flex items-center text-sm font-normal transition-all duration-200 rounded-lg {isCollapsed
                                ? 'justify-center px-3 py-3 [@media(max-height:860px)]:py-1.5'
                                : 'gap-3 px-3 py-1.5 [@media(max-height:860px)]:py-0.5'} {active
                                ? 'bg-foreground text-background hover:bg-foreground/85'
                                : 'text-foreground-alt hover:text-foreground hover:bg-surface-hover'}"
                            aria-current={active ? "page" : undefined}
                            title={isCollapsed ? item.label : undefined}
                            aria-label={isCollapsed ? linkName(item.label, badge) : undefined}
                        >
                            <!-- Words alone; reduced, the menu has room for the drawings only. -->
                            {#if isCollapsed}<item.icon size={20} strokeWidth={active ? 2 : 1.5} />{/if}
                            {#if !isCollapsed}
                                <span class={active ? 'text-base leading-6 font-medium' : 'text-base leading-6'}>{item.label}</span>
                                <NavBadge count={badge} class="ml-auto text-xs px-2 py-0.5 min-w-5" />
                            {:else}
                                <NavBadge count={badge} label="{badge} à voir" class="absolute top-1.5 right-1.5 text-xs px-1 min-w-4 leading-4" />
                            {/if}
                        </a>
                    </li>
                {/each}
            </ul>
        {/each}
    </nav>

    <!-- Sidebar Footer: the same account menu, expanded or collapsed -->
    <div
        class="py-4 border-t border-border-card {isCollapsed ? 'px-3' : 'px-6'}"
    >
        <div bind:this={account}>
            <DropdownMenu.Root>
                {#if !isCollapsed}
                    <div class="flex items-center gap-3">
                        <div
                            class="w-9 h-9 flex-shrink-0 rounded-full flex items-center justify-center bg-muted border border-border-card"
                        >
                            <span class="text-xs font-semibold text-foreground-alt uppercase">
                                {data.user.email[0].toUpperCase()}
                            </span>
                        </div>
                        <div class="flex-1 min-w-0">
                            <p class="text-sm font-medium text-foreground truncate tracking-tight">
                                {data.user.email}
                            </p>
                            <p class="text-xs text-muted-foreground capitalize">
                                {data.user.role}
                            </p>
                        </div>
                        <DropdownMenu.Trigger
                            class="flex-shrink-0 p-1.5 rounded-md text-foreground-alt hover:text-foreground hover:bg-muted data-[state=open]:bg-muted data-[state=open]:text-foreground transition-colors"
                            aria-label="Options utilisateur"
                            title="Options"
                        >
                            <EllipsisVertical size={16} />
                        </DropdownMenu.Trigger>
                    </div>
                {:else}
                    <!-- Collapsed: the avatar opens the same menu, beside the sidebar. -->
                    <DropdownMenu.Trigger
                        class="mx-auto flex w-9 h-9 rounded-full items-center justify-center bg-muted border border-border-card hover:border-foreground-alt transition-colors"
                        aria-label="Options utilisateur"
                        title={data.user.email}
                    >
                        <span class="text-xs font-semibold text-foreground-alt uppercase">
                            {data.user.email[0].toUpperCase()}
                        </span>
                    </DropdownMenu.Trigger>
                {/if}
                <DropdownMenu.Portal>
                    <DropdownMenu.Content
                        customAnchor={account}
                        side={isCollapsed ? "right" : "top"}
                        align={isCollapsed ? "end" : "start"}
                        sideOffset={isCollapsed ? 12 : 8}
                        onkeydown={holdInMenu}
                        class="back-office focus-override z-50 overflow-hidden rounded-lg border border-border-card bg-background py-1 text-foreground shadow-popover outline-none {isCollapsed
                            ? 'w-60'
                            : 'w-[var(--bits-dropdown-menu-anchor-width)]'}"
                    >
                        {#if isCollapsed}
                            <div class="px-3 py-2 border-b border-border-card mb-1">
                                <p class="text-sm font-medium text-foreground truncate tracking-tight">{data.user.email}</p>
                                <p class="text-xs text-muted-foreground capitalize">{data.user.role}</p>
                            </div>
                        {/if}
                        <DropdownMenu.Item>
                            {#snippet child({ props })}
                                <a {...props} href="https://germinalstudio.co" target="_blank" rel="noopener noreferrer" class={PLAIN}>
                                    <ExternalLink size={15} aria-hidden="true" />
                                    <span>Voir le site</span>
                                </a>
                            {/snippet}
                        </DropdownMenu.Item>
                        <DropdownMenu.Item>
                            {#snippet child({ props })}
                                <a {...props} href={data.staffPortalUrl} target="_blank" rel="noopener noreferrer" class={PLAIN}>
                                    <ExternalLink size={15} aria-hidden="true" />
                                    <span>Portail Staff</span>
                                </a>
                            {/snippet}
                        </DropdownMenu.Item>
                        <DropdownMenu.Item>
                            {#snippet child({ props })}
                                <a {...props} href="/admin/change-password" class={PLAIN}>
                                    <KeyRound size={15} aria-hidden="true" />
                                    <span>Changer le mot de passe</span>
                                </a>
                            {/snippet}
                        </DropdownMenu.Item>
                        <!-- As in Staff: the theme is chosen here, and the menu stays open to see it. -->
                        <DropdownMenu.Item class={PLAIN} closeOnSelect={false} onSelect={() => adminDarkMode.toggle()}>
                            {#if isDark}
                                <Sun size={15} aria-hidden="true" />
                                <span>Mode clair</span>
                            {:else}
                                <Moon size={15} aria-hidden="true" />
                                <span>Mode sombre</span>
                            {/if}
                        </DropdownMenu.Item>
                        <DropdownMenu.Separator class="my-1 border-t border-border-card" />
                        <DropdownMenu.Item
                            class="{ITEM} text-red-700 dark:text-red-300 data-highlighted:bg-red-50 dark:data-highlighted:bg-red-950/20"
                            onSelect={() => logoutForm?.requestSubmit()}
                        >
                            <LogOut size={15} aria-hidden="true" />
                            <span>Déconnexion</span>
                        </DropdownMenu.Item>
                    </DropdownMenu.Content>
                </DropdownMenu.Portal>
            </DropdownMenu.Root>
            <form method="POST" action="/logout" bind:this={logoutForm} hidden></form>
        </div>
    </div>
</aside>
