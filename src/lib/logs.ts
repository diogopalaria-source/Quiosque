import { getDataPath } from './utils';
import { collection, setDoc, serverTimestamp, getDocs, writeBatch, doc, query, where, limit } from 'firebase/firestore';
import { db, auth } from './firebase';
import { isQuotaExceeded, isQuotaError, markQuotaExceeded, sanitizeFirestorePayload } from './firestoreUtils';

export interface SystemLog {
  id?: string;
  data: string; // ISO date format 'YYYY-MM-DD' for date filtering
  timestamp: any;
  usuario: string; // User email
  acao: 'Criação' | 'Edição' | 'Exclusão' | 'Upload CSV';
  tipo: string; // 'Descarte' | 'Consumo Equipe' | 'Pagamento Equipe' | 'Pedido Compra' | 'Ficha Técnica' | 'Manual' | 'Ajuste Estoque' | 'Upload CSV'
  descricao: string;
  detalhesRef: {
    collection: string;
    docId: string;
    payload: any;
  };
}

/**
 * Non-blocking, quota-aware audit logger.
 * Returns immediately so attendant and admin actions NEVER stall waiting for a log write.
 */
export function logAction(
  acao: 'Criação' | 'Edição' | 'Exclusão' | 'Upload CSV',
  tipo: string,
  descricao: string,
  collectionName: string,
  docId: string,
  payload: any,
  overrideUser?: string
): Promise<void> {
  if (isQuotaExceeded()) {
    return Promise.resolve();
  }

  try {
    const todayStr = new Date().toISOString().split('T')[0];
    let userEmail = overrideUser;

    if (!userEmail) {
      const currentUser = auth.currentUser;
      if (currentUser && !currentUser.isAnonymous && currentUser.email) {
        const email = currentUser.email.toLowerCase();
        if (
          email === 'diogopalaria@gmail.com' ||
          email === 'gisele.palaria@gmail.com' ||
          email === 'diogo@cheney.com.br' ||
          email === 'diogopalaria@hotmail.com'
        ) {
          userEmail = currentUser.email;
        } else {
          userEmail = 'Operador';
        }
      } else {
        userEmail = 'Operador';
      }
    }

    const logRecord: Omit<SystemLog, 'id'> = sanitizeFirestorePayload({
      data: todayStr,
      timestamp: serverTimestamp(),
      usuario: userEmail,
      acao,
      tipo,
      descricao,
      detalhesRef: {
        collection: collectionName,
        docId: docId || '',
        payload: payload || {}
      }
    });

    const newLogRef = doc(collection(db, getDataPath('systemLogs')));
    // Fire-and-forget so UI never waits on log persistence
    void setDoc(newLogRef, logRecord).catch((err: any) => {
      if (isQuotaError(err)) {
        markQuotaExceeded();
      } else {
        console.warn('[SystemLog] Aviso não-bloqueante ao salvar log:', err?.message || err);
      }
    });
  } catch (err) {
    console.warn('[SystemLog] Erro ao preparar log:', err);
  }

  return Promise.resolve();
}

/**
 * Bounded automatic purge for logs older than `keepDays` (default: 10 days).
 * Uses a targeted query (`data < cutoffDateStr`, `limit(400)`) instead of reading the entire collection.
 */
export async function autoPurgeOldLogs(keepDays: number = 10): Promise<{ deleted: number; remaining: number }> {
  if (isQuotaExceeded()) {
    return { deleted: 0, remaining: 0 };
  }

  try {
    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - keepDays);
    const cutoffDateStr = cutoffDate.toISOString().split('T')[0];

    const logsRef = collection(db, getDataPath('systemLogs'));
    const oldLogsQuery = query(logsRef, where('data', '<', cutoffDateStr), limit(400));
    const snapshot = await getDocs(oldLogsQuery);

    if (snapshot.empty) {
      return { deleted: 0, remaining: 0 };
    }

    const batch = writeBatch(db);
    snapshot.docs.forEach((d) => {
      batch.delete(d.ref);
    });
    await batch.commit();

    return { deleted: snapshot.docs.length, remaining: 0 };
  } catch (err: any) {
    if (isQuotaError(err)) {
      markQuotaExceeded();
    } else {
      console.warn('[AutoPurgeLogs] Erro durante expurgo automático de logs:', err);
    }
    return { deleted: 0, remaining: 0 };
  }
}
