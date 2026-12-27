export let catalog;

export async function loadCatalog(origin, token) {
    const response = await fetch(new URL("/api/v1/lessons", origin), {
        headers: { Cookie: "rhythm_trainer_session=" + token },
    });
    if (!response.ok) throw new Error("Could not read the test catalog: " + response.status);
    catalog = await response.json();
}
