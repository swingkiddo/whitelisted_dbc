FROM rust:slim-bookworm

ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential \
    bzip2 \
    ca-certificates \
    curl \
    gnupg \
    libssl-dev \
    libudev-dev \
    pkg-config \
    && curl -fsSL https://deb.nodesource.com/setup_22.x | bash - \
    && apt-get install -y --no-install-recommends nodejs \
    && rm -rf /var/lib/apt/lists/*

# Install official Anza Agave / Solana CLI (includes cargo-build-sbf)
RUN sh -c "$(curl -sSfL https://release.anza.xyz/stable/install)"
ENV PATH="/root/.local/share/solana/install/active_release/bin:/usr/local/cargo/bin:${PATH}"

WORKDIR /workspace

# Pre-cache Pinocchio crates & SBF platform-tools during image build so user rebuilds take ~1s!
COPY program /workspace/program
RUN cd /workspace/program && cargo-build-sbf

# Pre-install TypeScript deployment scripts
COPY scripts/package.json scripts/package-lock.json /workspace/scripts/
RUN cd /workspace/scripts && npm ci
COPY scripts/tsconfig.json /workspace/scripts/
COPY scripts/src /workspace/scripts/src

COPY docker/deploy-entrypoint.sh /usr/local/bin/deploy-entrypoint.sh
RUN chmod +x /usr/local/bin/deploy-entrypoint.sh

ENV RUNTIME_DIR=/workspace/.runtime
ENTRYPOINT ["/usr/local/bin/deploy-entrypoint.sh"]
CMD ["deploy"]
