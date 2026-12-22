import { CommonActions, StackRouter } from '@react-navigation/native';

// ReviewScreen and DetailScreen go back with { pop: true }. Without it the router stacks a second Main
// on top, and the phone's back button reopens the form that was just saved.
test('going back to Main with pop removes the form from the stack', () => {
  const router = StackRouter({ initialRouteName: 'Main' });
  const options: any = { routeNames: ['Main', 'Detail', 'Review'], routeParamList: {}, routeGetIdList: {} };
  const start = router.getInitialState(options);
  const inForm = router.getStateForAction(start, CommonActions.navigate('Review', {}), options) as any;
  const names = (state: any) => state.routes.map((r: any) => r.name);
  expect(names(inForm)).toEqual(['Main', 'Review']);
  const back = router.getStateForAction(inForm, CommonActions.navigate('Main', { flash: 'Salvo' }, { pop: true }), options);
  expect(names(back)).toEqual(['Main']);
});
