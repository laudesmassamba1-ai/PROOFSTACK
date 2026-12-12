
// Streak Engine - Core logic for daily engagement
export interface UserStreak {
  streak: number;           // jours consécutifs
  totalLessons: number;     // leçons terminées jamais
  lessonsToday: number;     // leçons aujourd'hui
  xp: number;               // points d'expérience
  level: number;            // niveau de l'utilisateur
  lastLessonAt: Date;       // dernière leçon
  lastActivityAt: Date;     // dernière activité de quelque type que ce soit
  lastFailureAt: Date | null; // dernière fois qu'une leçon a échoué
  lastSuccessAt: Date;      // dernière leçon réussie
  reviewQueue: string[];    // questions en révision (spaced repetition)
  warnings: number;         // avertissements de streak en danger
  alertsSent: number;       // nombre d'alertes de streak envoyées
}

export interface StreakState {
  currentStreak: number;
  maxStreak: number;
  isOnStreak: boolean;
  streakFreeze: boolean;    // protect streak from one missed day
  streakEndsAt: Date | null;
}

/**
 * Démarre une nouvelle session d'apprentissage
 */
export function startSession(userId: string): UserStreak {
  return {
    streak: 0,
    totalLessons: 0,
    lessonsToday: 0,
    xp: 0,
    level: 1,
    lastLessonAt: new Date(0),
    lastActivityAt: new Date(0),
    lastFailureAt: null,
    lastSuccessAt: new Date(0),
    reviewQueue: [],
    warnings: 0,
    alertsSent: 0,
  };
}

/**
 * Enregistre une leçon terminée
 */
export function completeLesson(userId: string, streakTracker: UserStreak): UserStreak {
  const now = new Date();
  const lastActivity = streakTracker.lastActivityAt;
  
  // Mise à jour du streak
  let newStreak;
  if (lastActivity) {
    const diffHours = (now.getTime() - lastActivity.getTime()) / (1000 * 60 * 60);
    if (diffHours <= 24) {
      // Dans les 24h - streak continue
      newStreak = streakTracker.streak + 1;
    } else {
      // Plus de 24h - reset
      newStreak = 1;
    }
  } else {
    newStreak = 1; // Première leçon
  }
  
  return {
    ...streakTracker,
    streak: newStreak,
    totalLessons: streakTracker.totalLessons + 1,
    lessonsToday: streakTracker.lessonsToday + 1,
    xp: streakTracker.xp + 10, // 10 XP par leçon
    level: Math.floor(streakTracker.xp / 100) + 1,
    lastLessonAt: now,
    lastActivityAt: now,
    lastSuccessAt: now,
    // Maintenance du queue de révision
    reviewQueue: updateReviewQueue(streakTracker.reviewQueue, now),
    warnings: 0, // Reset warnings on success
    alertsSent: streakTracker.alertsSent,
  };
}

/**
 * Enregistre un échec de leçon
 */
export function failLesson(userId: string, streakTracker: UserStreak): UserStreak {
  const now = new Date();
  
  let newStreak;
  if (streakTracker.streak === 0) {
    newStreak = 0;
  } else if (streakTracker.streak >= 7) {
    // 7+ jours - pas de reset complet mais décrément
    newStreak = Math.max(1, streakTracker.streak - 1);
  } else {
    newStreak = 0; // Reset complet sous 7 jours
  }
  
  return {
    ...streakTracker,
    streak: newStreak,
    totalLessons: streakTracker.totalLessons + 1,
    lessonsToday: 0, // Reset lessons today au échec
    xp: Math.max(0, streakTracker.xp - 5), // Perte de 5 XP en cas d'échec
    lastLessonAt: now,
    lastActivityAt: now,
    lastFailureAt: now,
    lastSuccessAt: streakTracker.lastSuccessAt,
    warnings: streakTracker.warnings + 1,
    alertsSent: streakTracker.alertsSent,
  };
}

/**
 * Vérifie si une notification de streak doit être envoyée
 */
export function checkStreakAlerts(streakTracker: UserStreak): { alert: boolean; message: string } {
  const { streak, warnings, alertsSent } = streakTracker;
  
  if (streak >= 7 && warnings >= 1 && alertsSent < 1) {
    return { alert: true, message: `Ton streak de ${streak} jours est en danger ! Envoie une notification.` };
  }
  if (streak >= 30 && warnings >= 2 && alertsSent < 2) {
    return { alert: true, message: `Félicitations ! Ton streak de ${streak} jours est incroyable !` };
  }
  if (streak >= 100 && warnings >= 3 && alertsSent < 3) {
    return { alert: true, message: `Légende ! ${streak} jours de constance absolue !` };
  }
  
  return { alert: false, message: '' };
}

/**
 * Mise à jour de la queue de révision (spaced repetition)
 */
function updateReviewQueue(queue: string[], now: Date): string[] {
  // Simple implementation - remove expired items, add new lesson ID
  const dayMs = 24 * 60 * 60 * 1000;
  const weekMs = 7 * dayMs;
  const monthMs = 30 * dayMs;
  
  const filtered = queue.filter(id => {
    // Chaque ID a une date d'expiration associée stockée ailleurs
    return true; // Simplifié - en vrai, on vérifierait la date
  });
  
  // Ajouter la leçon actuelle à la queue
  filtered.push(`lesson_${now.getTime()}`);
  return filtered.slice(0, 20); // Max 20 items en revue
}
