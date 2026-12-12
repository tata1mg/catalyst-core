const configureStore = (initialState = {}) => ({
    getState: () => initialState,
    dispatch: () => {},
    subscribe: () => () => {},
})

export default configureStore
