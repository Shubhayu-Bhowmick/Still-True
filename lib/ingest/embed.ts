import { pipeline, type FeatureExtractionPipeline } from "@huggingface/transformers";

/**
 * Embeddings, in process.
 *
 * The reason is not cost. A hosted embedding endpoint can change the model
 * behind a stable name without notice, and when it does every vector already
 * in the index was produced by a different model than every new query.
 * Retrieval quality collapses, nothing throws, and the first symptom is
 * verdicts quietly getting worse.
 *
 * A local model is a file with a version string. It changes when we change it,
 * and that string is written next to every vector so a mismatch is visible
 * rather than inferred.
 */

export const EMBEDDING_MODEL = "Xenova/bge-small-en-v1.5";
export const EMBEDDING_DIMENSIONS = 384;

let extractor: FeatureExtractionPipeline | null = null;

async function getExtractor(): Promise<FeatureExtractionPipeline> {
  if (extractor) return extractor;
  extractor = await pipeline("feature-extraction", EMBEDDING_MODEL);
  return extractor;
}

/**
 * Batched because the per-call overhead dominates otherwise, and bounded
 * because the whole batch sits in memory at once.
 */
/**
 * BGE is trained asymmetrically: a query carries an instruction prefix and a
 * passage carries none.
 *
 * Embedding both sides identically is not a small loss of quality. The query
 * lands in a different region of the space than the passages it is meant to
 * match, so a statement about Groq rate limits can fail to retrieve the Groq
 * rate limits page sitting in the index — and the verifier, correctly, then
 * reports that no evidence exists. The failure presents as the corpus being
 * incomplete rather than as a retrieval bug, which is what makes it worth a
 * comment this long.
 *
 * The model card is explicit that passages must NOT be prefixed, so this
 * changes the query side only and existing embeddings stay valid.
 */
export const QUERY_INSTRUCTION = "Represent this sentence for searching relevant passages: ";

export async function embedQuery(query: string): Promise<number[]> {
  const [vector] = await embed([QUERY_INSTRUCTION + query]);
  return vector;
}

export async function embed(texts: string[], batchSize = 16): Promise<number[][]> {
  if (texts.length === 0) return [];
  const model = await getExtractor();
  const out: number[][] = [];

  for (let i = 0; i < texts.length; i += batchSize) {
    const batch = texts.slice(i, i + batchSize);
    // Mean pooling and L2 normalisation, so cosine similarity reduces to a
    // dot product and pgvector's cosine operator behaves as expected.
    const tensor = await model(batch, { pooling: "mean", normalize: true });
    const rows = tensor.tolist() as number[][];
    for (const row of rows) {
      if (row.length !== EMBEDDING_DIMENSIONS) {
        throw new Error(
          `embedding width ${row.length}, expected ${EMBEDDING_DIMENSIONS} — the schema and the model disagree`,
        );
      }
      out.push(row);
    }
  }

  return out;
}
