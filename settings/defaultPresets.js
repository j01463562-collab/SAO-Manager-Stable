// Default presets. A preset = a character template (resources/attributes/etc.)
// + party-wide shared resources. Users can save/load their own from the
// settings menu.
export const defaultPresets = [
    {
        name: "SAO Aincrad (Cardinal)",
        characterTemplate: {
            resources: [
                { name: "Health", value: 100, min: 0, max: "80+(Level*20)", always_inject: true },
                { name: "Mana", value: 10, min: 0, max: "8+(Level*2)" },
            ],
            attributes: [
                { name: "Strength", value: 6 },
                { name: "Agility", value: 7 },
                { name: "Dexterity", value: 6 },
                { name: "Vitality", value: 5 },
            ],
            inventory: [
                { name: "Potion", qty: 2, description: "Standard recovery vial (+40 HP)." },
                { name: "Teleport Crystal", qty: 1, description: "Cardinal emergency warp crystal to safe zone." },
            ],
            skills: [],
            passives: [],
        },
        // The SAO v7.3 adapter creates a separate ¤ wallet for each active
        // lane/era when that world's balance appears in the HUD. Do not seed a
        // universal Cor purse or duplicate the character's Potion inventory.
        sharedResources: [],
    },
    {
        name: "Default Preset",
        characterTemplate: {
            resources: [
                { name: "Health", value: 100, min: 0, max: "100+(Level*10)" },
                { name: "Mana", value: 50, min: 0, max: 50 },
                { name: "Stamina", value: 30, min: 0, max: 30 },
            ],
            attributes: [
                { name: "Strength", value: 5 },
                { name: "Fortitude", value: 5 },
                { name: "Dexterity", value: 5 },
                { name: "Charisma", value: 5 },
            ],
            inventory: [],
            skills: [],
            passives: [],
        },
        sharedResources: [
            { name: "Gold Coins", qty: 50, description: "Party purse." },
            { name: "Supplies", qty: 4, description: "Party expendable supplies." },
        ],
    },
];
