import React from 'react'
import styles from './Releases.scss'

export default function ReleaseTitleCard({ version, tone }) {
    return (
        <span className={styles.titleCard} data-tone={tone === 'mint' ? 'mint' : undefined} aria-hidden="true">
            <span className={styles.titleCardLabel}>
                <span className={styles.titleCardLogo} />
                Catalyst
            </span>
            <span className={styles.titleCardVersion}>{version}</span>
        </span>
    )
}
