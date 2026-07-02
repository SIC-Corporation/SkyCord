let localMaintenance = false;
let globalMaintenance = false;
let servicesStopped = false;

function inMaintenance() {
    return localMaintenance || globalMaintenance;
}

module.exports = {

    getState() {
        return {
            localMaintenance,
            globalMaintenance,
            servicesStopped
        };
    },

    async updatePresence(client) {

        if (servicesStopped) {

            await client.user.setPresence({
                status: "dnd",
                activities: [{
                    name: "⛔ Services Disabled",
                    type: 0
                }]
            });

            return;
        }

        if (inMaintenance()) {

            await client.user.setPresence({
                status: "idle",
                activities: [{
                    name: "🚧 Maintenance Mode",
                    type: 0
                }]
            });

            return;
        }

        await client.user.setPresence({
            status: "online",
            activities: [{
                name: "Ready!",
                type: 0
            }]
        });

    },

    async setLocal(client, enabled) {
        localMaintenance = enabled;
        await this.updatePresence(client);
    },

    async setGlobal(client, enabled) {
        globalMaintenance = enabled;
        await this.updatePresence(client);
    },

    async setStopped(client, enabled) {
        servicesStopped = enabled;
        await this.updatePresence(client);
    }

};
