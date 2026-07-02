const express = require("express");
const router = express.Router();

module.exports = (client, maintenance) => {

    router.post("/", async (req, res) => {

        try {

            // Authenticate Bootloader
            const auth = req.headers.authorization;

            if (auth !== `Bearer ${process.env.BOOTLOADER_KEY}`) {
                return res.status(401).json({
                    success: false,
                    error: "Unauthorized"
                });
            }

            const { command, enabled } = req.body;

            switch (command) {

                case "globalMaintenance":

                    await maintenance.setGlobal(client, enabled);

                    return res.json({
                        success: true,
                        command
                    });

                case "localMaintenance":

                    await maintenance.setLocal(client, enabled);

                    return res.json({
                        success: true,
                        command
                    });

                case "stopServices":

                    await maintenance.setStopped(client, enabled);

                    return res.json({
                        success: true,
                        command
                    });

                case "startServices":

                    await maintenance.setStopped(client, false);
                    await maintenance.setGlobal(client, false);

                    return res.json({
                        success: true,
                        command
                    });

                case "status":

                    return res.json({
                        success: true,
                        state: maintenance.getState()
                    });

                default:

                    return res.status(400).json({
                        success: false,
                        error: "Unknown command."
                    });

            }

        } catch (err) {

            console.error(err);

            return res.status(500).json({
                success: false,
                error: err.message
            });

        }

    });

    return router;

};
