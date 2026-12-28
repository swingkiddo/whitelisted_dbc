import './quiet'
import dotenv from 'dotenv'
import path from 'path'

/**
 * Loads the `.env` at the repo root, the same file Docker Compose reads. Import this first: other
 * modules read process.env while they load. Variables that are already set win over the file.
 */
dotenv.config({ path: path.resolve(__dirname, '../../../.env') })
