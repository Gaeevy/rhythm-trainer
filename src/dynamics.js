export const DEFAULT_DYNAMICS = Object.freeze({ ghostMaxVelocity: 45, accentMinVelocity: 75 });

export function isMidiVelocity(value) {
    return Number.isInteger(value) && value >= 1 && value <= 127;
}

export function validDynamicsThresholds(thresholds) {
    if (!thresholds || typeof thresholds !== "object" || Array.isArray(thresholds)) return false;
    const { ghostMaxVelocity, accentMinVelocity } = thresholds;
    return isMidiVelocity(ghostMaxVelocity) && isMidiVelocity(accentMinVelocity)
        && ghostMaxVelocity < accentMinVelocity;
}

export function noteDynamic(dynamics, tick) {
    if (dynamics?.accents?.includes(tick)) return "accent";
    if (dynamics?.ghosts?.includes(tick)) return "ghost";
    return dynamics?.unmarked;
}

export function assessDynamic(dynamic, velocity, { ghostMaxVelocity, accentMinVelocity }) {
    if (!dynamic || !isMidiVelocity(velocity)) return null;
    if (dynamic === "ghost" && velocity > ghostMaxVelocity) return "too_loud";
    if (dynamic === "accent" && velocity < accentMinVelocity) return "too_soft";
    return "on_target";
}
