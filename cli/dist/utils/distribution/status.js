import { CHANNEL_STATUSES, CHANNELS, STATUS_ICONS, } from "./channels.js";
import { channelsForResource } from "./tools.js";
export function buildStatusGrid(dist, resources) {
    const apps = Object.keys(dist.apps).sort((a, b) => a.localeCompare(b));
    const applicableByApp = new Map();
    for (const resource of resources ?? []) {
        applicableByApp.set(resource.name, new Set(channelsForResource(resource).map((c) => c.id)));
    }
    const extraIds = [
        ...new Set(Object.values(dist.apps).flatMap((app) => Object.keys(app.channels ?? {}))),
    ]
        .filter((id) => !CHANNELS.some((c) => c.id === id))
        .sort((a, b) => a.localeCompare(b));
    const channelList = [
        ...CHANNELS.map((c) => ({ id: c.id, name: c.name })),
        ...extraIds.map((id) => ({ id, name: id })),
    ];
    return {
        apps,
        channels: channelList.map((channel) => ({
            ...channel,
            cells: Object.fromEntries(apps.map((app) => {
                const explicit = dist.apps[app]?.channels?.[channel.id];
                if (explicit)
                    return [app, explicit];
                const applicable = applicableByApp.get(app);
                const status = applicable && !applicable.has(channel.id) ? "n/a" : "todo";
                return [app, { status }];
            })),
        })),
    };
}
export function formatStatusGrid(grid) {
    const legend = CHANNEL_STATUSES.map((s) => `${STATUS_ICONS[s]} ${s}`).join(" · ");
    const header = ["Channel", ...grid.apps];
    const rows = grid.channels.map((c) => [
        c.name,
        ...grid.apps.map((app) => STATUS_ICONS[c.cells[app].status]),
    ]);
    const lines = [
        legend,
        "",
        `| ${header.join(" | ")} |`,
        `| ${header.map(() => "---").join(" | ")} |`,
    ];
    for (const r of rows)
        lines.push(`| ${r.join(" | ")} |`);
    return lines.join("\n");
}
